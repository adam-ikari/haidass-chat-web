import { LuaFactory } from 'wasmoon'

export interface LuaSandboxResult {
  output: string | null
  error?: 'timeout' | 'runtime' | 'unavailable'
}

let factoryPromise: Promise<LuaFactory> | null = null

function getFactory(): Promise<LuaFactory> {
  if (!factoryPromise) {
    const wasmUrl = new URL('lua/glue.wasm', document.baseURI).href
    factoryPromise = Promise.resolve(new LuaFactory(wasmUrl))
    factoryPromise.catch(() => {
      factoryPromise = null
    })
  }
  return factoryPromise
}

const WRAPPER = `
local __outputs = 0
local __env = {
  math = math,
  string = {
    byte = string.byte, char = string.char, len = string.len,
    lower = string.lower, upper = string.upper, reverse = string.reverse,
    sub = string.sub, format = string.format,
  },
  table = {
    concat = table.concat, insert = table.insert, remove = table.remove,
    sort = table.sort, unpack = table.unpack,
  },
  tonumber = tonumber, tostring = tostring, type = type,
  pairs = pairs, ipairs = ipairs, next = next, select = select,
  assert = assert, error = error, rawget = rawget, rawset = rawset,
  print = function(...)
    local n = select('#', ...)
    local parts = {}
    for i = 1, n do parts[i] = tostring(select(i, ...)) end
    __capture(table.concat(parts, '\\t'))
  end,
}
local __chunk, __err = load(__user_code, 'calculator', 't', __env)
if not __chunk then
  __capture('ERR:' .. tostring(__err))
  return
end
local __steps = 0
debug.sethook(function()
  __steps = __steps + 1
  if __steps > 3000 then error('step limit', 0) end
end, '', 1000)
local __ok, __res = xpcall(__chunk, function(e) return tostring(e) end)
debug.sethook()
if not __ok then
  __capture('ERR:' .. tostring(__res))
elseif __outputs == 0 and __res ~= nil then
  __capture(tostring(__res))
end
`

function cleanOutput(parts: string[]): string | null {
  const text = parts
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ')
    .slice(0, 600)
    .trim()
  if (!text) return null
  if (/^(?:ERR:|error:)/i.test(text)) return null
  return text
}

/**
 * Run model-generated Lua code in a one-shot WebAssembly sandbox (Lua 5.4 via
 * wasmoon, ~420 KB). No os/io/debug/package/require/JS bridge is exposed to
 * the code; only safe math/string/table/basic functions, an instruction cap,
 * output cap and a JS timeout. User input is never executed directly.
 */
export async function runLuaSandbox(code: string): Promise<LuaSandboxResult> {
  const source = code.trim()
  if (!source || source.length > 4000) return { output: null, error: 'runtime' }
  let engine: Awaited<ReturnType<LuaFactory['createEngine']>> | null = null
  let timer: number | null = null
  try {
    const factory = await getFactory()
    engine = await factory.createEngine()
    const lua = engine
    const chunks: string[] = []
    lua.global.set('__user_code', source)
    lua.global.set('__capture', (text: string) => {
      if (chunks.length < 8) {
        chunks.push(String(text).slice(0, 300))
      }
    })
    const result = await Promise.race([
      lua.doString(WRAPPER).then(() => ({ kind: 'done' as const })),
      new Promise<{ kind: 'timeout' }>((resolve) => {
        timer = window.setTimeout(() => resolve({ kind: 'timeout' }), 2000)
      }),
    ])
    if (result.kind === 'timeout') return { output: null, error: 'timeout' }
    const output = cleanOutput(chunks)
    return output ? { output } : { output: null, error: 'runtime' }
  } catch (err) {
    console.warn('lua sandbox failed', err)
    return { output: null, error: 'unavailable' }
  } finally {
    if (timer !== null) window.clearTimeout(timer)
    try {
      engine?.global.close()
    } catch {
      // ignore close failure
    }
  }
}
