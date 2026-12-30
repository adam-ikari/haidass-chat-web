/// <reference types="node" />
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addProjectMember,
  createProject,
  createProjectRecord,
  exportEncryptedBackup,
  exportIdentityBackup,
  exportPublicIdentity,
  generateMemberIdentity,
  importProjectState,
  memberFromIdentity,
  mergeProjectRecords,
  mergeRemoteState,
  parsePublicIdentity,
  readProjectRecord,
  removeProjectMember,
  restoreEncryptedBackup,
  restoreIdentityBackup,
  rotateProjectKeys,
  unlockEpochKeys,
  verifyManifestHistory,
  verifySignedManifest,
  type LocalIdentity,
  type ProjectState,
} from '../src/lib/project-crypto.ts'

async function projectWithMember(): Promise<{
  owner: LocalIdentity
  alice: LocalIdentity
  state: ProjectState
}> {
  const owner = await generateMemberIdentity()
  const initial = await createProject(owner, '研究小组', 1000)
  const alice = await generateMemberIdentity()
  const state = await addProjectMember(owner, initial, alice, 2000)
  return { owner, alice, state }
}

test('owner creates a signed project with a whitelist', async () => {
  const owner = await generateMemberIdentity()
  const state = await createProject(owner, '本地项目', 1000)
  const manifest = await verifySignedManifest(state.manifest)
  assert.equal(manifest.ownerId, owner.id)
  assert.equal(manifest.epoch, 1)
  assert.deepEqual(manifest.members.map((member) => member.id), [owner.id])
  assert.equal(manifest.members[0].role, 'owner')
  assert.equal(manifest.members[0].signingKey.d, undefined)
  assert.equal(manifest.members[0].agreementKey.d, undefined)
  await verifyManifestHistory(state.manifests)
})

test('only the owner can change membership or rotate keys', async () => {
  const owner = await generateMemberIdentity()
  const state = await createProject(owner, '权限', 1000)
  const alice = await generateMemberIdentity()
  const bob = await generateMemberIdentity()
  const withAlice = await addProjectMember(owner, state, alice, 2000)
  await assert.rejects(() => addProjectMember(alice, withAlice, bob, 3000), /owner/)
  await assert.rejects(() => addProjectMember(bob, withAlice, bob, 3000), /owner/)
  await assert.rejects(() => removeProjectMember(alice, withAlice, owner.id, 3000), /owner/)
  await assert.rejects(() => rotateProjectKeys(alice, withAlice, 3000), /owner/)
})

test('members are whitelisted, added with key rotation, and can read/write records', async () => {
  const { owner, alice, state } = await projectWithMember()
  assert.equal(state.manifest.manifest.epoch, 2)
  assert.equal(state.manifests.length, 2)
  assert.deepEqual(
    state.manifest.manifest.members.map((member) => member.role).sort(),
    ['member', 'owner'],
  )
  const ownerRecord = await createProjectRecord(owner, state, '主人留言', 3000)
  const aliceRecord = await createProjectRecord(alice, state, '成员留言', 3001)
  assert.equal(await readProjectRecord(alice, state, ownerRecord), '主人留言')
  assert.equal(await readProjectRecord(owner, state, aliceRecord), '成员留言')

  const outsider = await generateMemberIdentity()
  await assert.rejects(() => createProjectRecord(outsider, state, '越权', 3002), /member/)
})

test('tampering with manifest, signatures, or ciphertext is rejected', async () => {
  const { owner, alice, state } = await projectWithMember()
  const record = await createProjectRecord(alice, state, '机密内容', 3000)
  const tamperedRecord = { ...record, ciphertext: record.ciphertext.slice(0, -2) + 'AA' }
  await assert.rejects(
    () => readProjectRecord(owner, state, tamperedRecord),
    /decrypt|signature/,
  )
  const tamperedManifest = structuredClone(state)
  tamperedManifest.manifest.signature = tamperedManifest.manifest.signature.slice(0, -2) + 'AA'
  await assert.rejects(() => verifySignedManifest(tamperedManifest.manifest), /signature/)
})

test('removing a member rotates the epoch key and rejects their new records', async () => {
  const { owner, alice, state } = await projectWithMember()
  const oldEpoch = state.manifest.manifest.epoch
  const aliceStaleRecord = await createProjectRecord(alice, state, '移除前离线消息', 3000)
  const next = await removeProjectMember(owner, state, alice.id, 4000)
  assert.equal(next.manifest.manifest.epoch, oldEpoch + 1)
  assert.equal(next.manifest.manifest.members.some((member) => member.id === alice.id), false)

  const aliceKeys = await unlockEpochKeys(alice, next)
  assert.equal(aliceKeys.has(next.manifest.manifest.epoch), false)
  await assert.rejects(() => createProjectRecord(alice, next, '移除后写入', 5000), /member/)

  const merged = await mergeProjectRecords(owner, next, [aliceStaleRecord])
  assert.equal(merged.added.length, 0)
  assert.equal(merged.rejected.length, 1)
  assert.match(merged.rejected[0].reason, /active member/)

  const newRecord = await createProjectRecord(owner, next, '新纪元内容', 6000)
  assert.equal(await readProjectRecord(owner, next, newRecord), '新纪元内容')
  await assert.rejects(() => readProjectRecord(alice, next, newRecord), /epoch key/)

  const staleRemote = { ...next, records: [aliceStaleRecord] }
  const mergedAfterRevoke = await mergeRemoteState(next, owner, staleRemote)
  assert.equal(mergedAfterRevoke.records.length, 0)
})

test('key rotation keeps old history readable and creates a new epoch key', async () => {
  const { owner, alice, state } = await projectWithMember()
  const oldKeys = await unlockEpochKeys(owner, state)
  const next = await rotateProjectKeys(owner, state, 3000)
  const newKeys = await unlockEpochKeys(owner, next)
  assert.equal(next.manifests.length, 3)
  assert.notDeepEqual(oldKeys.get(2), newKeys.get(3))
  const aliceKeys = await unlockEpochKeys(alice, next)
  assert.ok(aliceKeys.get(3))
})

test('offline records merge idempotently and conflicting duplicates are rejected', async () => {
  const { owner, alice, state } = await projectWithMember()
  const offline = await createProjectRecord(alice, state, '离线记录', 3000)
  const first = await mergeProjectRecords(owner, state, [offline])
  assert.equal(first.added.length, 1)
  assert.equal(first.rejected.length, 0)
  const second = await mergeProjectRecords(owner, first.state, [offline])
  assert.equal(second.added.length, 0)
  assert.equal(second.rejected.length, 0)
  assert.equal(second.state.records.length, 1)

  const conflicting = { ...offline, ciphertext: offline.ciphertext.slice(0, -2) + 'AA' }
  const conflictMerge = await mergeProjectRecords(owner, first.state, [conflicting])
  assert.equal(conflictMerge.added.length, 0)
  assert.equal(conflictMerge.rejected[0].reason, 'duplicate-id-conflict')
  assert.equal(conflictMerge.state.records.length, 1)
})

test('remote state merge advances manifests and preserves local records', async () => {
  const { owner, alice, state } = await projectWithMember()
  const bob = await generateMemberIdentity()
  const localRecord = await createProjectRecord(alice, state, '本地已有', 3000)
  const localState = (await mergeProjectRecords(owner, state, [localRecord])).state
  const remoteState = await addProjectMember(owner, localState, bob, 4000)
  const remoteRecord = await createProjectRecord(bob, remoteState, '远端新增', 5000)
  const remoteWithRecord = (await mergeProjectRecords(owner, remoteState, [remoteRecord])).state
  const merged = await mergeRemoteState(localState, owner, remoteWithRecord)
  assert.equal(merged.manifest.manifest.epoch, 3)
  assert.equal(merged.records.length, 2)
  assert.equal(await readProjectRecord(owner, merged, localRecord), '本地已有')
  assert.equal(await readProjectRecord(owner, merged, remoteRecord), '远端新增')

  const staleRecord = await createProjectRecord(alice, localState, '旧纪元远端记录', 6000)
  const staleRemote = { ...localState, records: [staleRecord] }
  const mergedStale = await mergeRemoteState(remoteWithRecord, owner, staleRemote)
  assert.equal(mergedStale.manifest.manifest.epoch, 3)
  assert.equal(mergedStale.records.length, 3)
  assert.equal(await readProjectRecord(owner, mergedStale, staleRecord), '旧纪元远端记录')
  assert.equal(await readProjectRecord(owner, mergedStale, remoteRecord), '远端新增')
})

test('encrypted backup round-trips and rejects wrong passphrase or tampering', async () => {
  const { owner, alice, state } = await projectWithMember()
  const record = await createProjectRecord(alice, state, '备份内容', 3000)
  const withRecord = (await mergeProjectRecords(owner, state, [record])).state
  const backup = await exportEncryptedBackup(alice, withRecord, 'correct horse battery staple')
  assert.equal(backup.includes('备份内容'), false)
  assert.equal(backup.includes(alice.signingPrivateKey.d ?? 'PRIVATE'), false)

  await assert.rejects(
    () => restoreEncryptedBackup(backup, 'wrong passphrase'),
    /decrypt failed/,
  )
  const restored = await restoreEncryptedBackup(backup, 'correct horse battery staple')
  assert.equal(restored.identity.id, alice.id)
  assert.equal(await readProjectRecord(restored.identity, restored.state, record), '备份内容')

  const parsed = JSON.parse(backup) as { ciphertext: string }
  const tampered = JSON.stringify({
    ...parsed,
    ciphertext: parsed.ciphertext.slice(0, -2) + 'AA',
  })
  await assert.rejects(
    () => restoreEncryptedBackup(tampered, 'correct horse battery staple'),
    /decrypt failed/,
  )
})

test('manifest rollback and broken chain are rejected', async () => {
  const { owner, state } = await projectWithMember()
  const next = await rotateProjectKeys(owner, state, 3000)
  const broken = {
    ...next,
    manifests: [next.manifests[0], next.manifests[2]],
  }
  await assert.rejects(() => verifyManifestHistory(broken.manifests), /chain|epoch/)
})

test('public package and encrypted identity backup support joining without exposing private keys', async () => {
  const owner = await generateMemberIdentity()
  const member = await generateMemberIdentity()
  const initial = await createProject(owner, '加入测试', 1000)
  const earlyRecord = await createProjectRecord(owner, initial, '加入前记录', 1500)
  const initialWithRecord = (await mergeProjectRecords(owner, initial, [earlyRecord])).state

  const publicPackage = await exportPublicIdentity(member)
  assert.equal(publicPackage.includes(member.signingPrivateKey.d ?? 'PRIVATE'), false)
  const parsed = await parsePublicIdentity(publicPackage)
  assert.equal((await memberFromIdentity(parsed, 'member', 1)).id, member.id)
  await assert.rejects(
    () => parsePublicIdentity(publicPackage.replace('"signingKey":{', `"signingKey":{"d":"x",`)),
    /private|package/,
  )

  const joined = await addProjectMember(owner, initialWithRecord, parsed, 2000)
  const transfer = JSON.parse(JSON.stringify(joined)) as ProjectState
  const memberState = await importProjectState(member, transfer)
  assert.equal(memberState.manifest.manifest.members.length, 2)
  await assert.rejects(() => readProjectRecord(member, memberState, earlyRecord), /epoch key/)
  const memberRecord = await createProjectRecord(member, memberState, '成员加入后记录', 3000)
  assert.equal(await readProjectRecord(owner, joined, memberRecord), '成员加入后记录')

  const ownerMerged = await importProjectState(owner, { ...memberState, records: [memberRecord] }, joined)
  assert.equal(ownerMerged.records.length, 2)
  assert.equal(await readProjectRecord(owner, ownerMerged, memberRecord), '成员加入后记录')

  const identityBackup = await exportIdentityBackup(member, 'identity passphrase')
  assert.equal(identityBackup.includes(member.signingPrivateKey.d ?? 'PRIVATE'), false)
  const restoredIdentity = await restoreIdentityBackup(identityBackup, 'identity passphrase')
  assert.equal(restoredIdentity.id, member.id)
  await assert.rejects(
    () => restoreIdentityBackup(identityBackup, 'wrong passphrase'),
    /decrypt failed/,
  )
})

