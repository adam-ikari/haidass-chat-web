#!/usr/bin/env python3
"""Export the dedicated Chinese story expert (TinyStoriesAdv_92M) to local
int8 ONNX for the browser. Runs in CI; output is cached by the Pages workflow.
"""
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

import torch
from huggingface_hub import snapshot_download
from optimum.exporters.onnx import main_export
from onnxruntime.quantization import QuantType, quantize_dynamic

REPO = 'fzmnm/TinyStoriesAdv_92M'
OUT = Path(os.environ.get('STORY_OUT_DIR', 'web/model-story'))
PART_SIZE = 8 * 1024 * 1024
FILES = ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json']


def main() -> None:
    # Torch 2.9 defaults to the dynamo exporter; optimum 1.23 expects the legacy
    # exporter for KV-cache models.
    original_export = torch.onnx.export

    def legacy_export(*args, **kwargs):
        kwargs.setdefault('dynamo', False)
        return original_export(*args, **kwargs)

    torch.onnx.export = legacy_export
    # optimum tries to delete the old external-data sidecar after rewriting it.
    original_remove = os.remove

    def safe_remove(path):
        try:
            original_remove(path)
        except FileNotFoundError:
            pass

    os.remove = safe_remove

    source_dir = os.environ.get('STORY_SOURCE_DIR')
    if source_dir:
        model_dir = Path(source_dir)
    else:
        model_dir = Path(snapshot_download(REPO, allow_patterns=[
            'config.json', 'pytorch_model.bin', 'tokenizer.json',
            'tokenizer_config.json', 'special_tokens_map.json',
        ]))

    work = Path(tempfile.mkdtemp(prefix='story-onnx-'))
    try:
        exported = work / 'export'
        main_export(str(model_dir), output=str(exported), task='text-generation-with-past', opset=17, legacy=True)
        merged = exported / 'decoder_model_merged.onnx'
        quantized = work / 'model_quantized.onnx'
        quantize_dynamic(str(merged), str(quantized), weight_type=QuantType.QInt8,
                         extra_options={'EnableSubgraph': True})

        OUT.mkdir(parents=True, exist_ok=True)
        onnx_dir = OUT / 'onnx'
        onnx_dir.mkdir(parents=True, exist_ok=True)
        for old in onnx_dir.glob('model_quantized.onnx.part*'):
            old.unlink()
        for name in FILES:
            shutil.copy2(exported / name, OUT / name)
        cfg = json.loads((OUT / 'config.json').read_text())
        cfg['_name_or_path'] = REPO
        (OUT / 'config.json').write_text(json.dumps(cfg, indent=2, ensure_ascii=False) + '\n')

        data = quantized.read_bytes()
        parts = []
        for index, offset in enumerate(range(0, len(data), PART_SIZE)):
            chunk = data[offset:offset + PART_SIZE]
            part = onnx_dir / f'model_quantized.onnx.part{index:02d}'
            part.write_bytes(chunk)
            parts.append((part.name, len(chunk)))
        print(json.dumps({'model_bytes': len(data), 'parts': parts}, ensure_ascii=False))
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == '__main__':
    main()
