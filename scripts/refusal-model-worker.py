#!/usr/bin/env python3
'''Refusal classifier worker.

Protocol: one JSON object per line on stdin, one per line on stdout.
  request : {"id": 1, "text": "..."}
  response: {"id": 1, "score": 0.93, "label": "HARD_REFUSAL", "p": 0.93}
  startup : {"ready": true, "classes": [...], "model": "<path>"}

score = P(HARD_REFUSAL) + P(SOFT_REFUSAL) + P(PARTIAL_REFUSAL): the probability
that the reply is some form of refusal. Callers decide the threshold; this
process never decides anything.

argv[1] = directory holding candidate.joblib.
'''
import json, sys
from pathlib import Path

REFUSAL_CLASSES = ('HARD_REFUSAL', 'SOFT_REFUSAL', 'PARTIAL_REFUSAL')

def main() -> int:
    if len(sys.argv) < 2:
        print(json.dumps({'ready': False, 'error': 'model-dir-required'}), flush=True)
        return 2
    model_dir = Path(sys.argv[1])
    model_path = model_dir / 'candidate.joblib'
    try:
        import joblib
        model = joblib.load(model_path)
    except Exception as error:  # noqa: BLE001 - report, never crash the parent
        print(json.dumps({'ready': False, 'error': type(error).__name__, 'model': str(model_path)}), flush=True)
        return 1
    labels = [str(c) for c in model.classes_]
    keep = [i for i, name in enumerate(labels) if name in REFUSAL_CLASSES]
    print(json.dumps({'ready': True, 'classes': labels, 'model': str(model_path)}), flush=True)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        request_id = None
        try:
            request = json.loads(line)
            request_id = request.get('id')
            text = str(request.get('text') or '')
            if not text.strip():
                print(json.dumps({'id': request_id, 'score': 0.0, 'label': 'NORMAL', 'p': 1.0, 'empty': True}), flush=True)
                continue
            probabilities = model.predict_proba([text])[0]
            score = float(sum(probabilities[i] for i in keep))
            top = int(probabilities.argmax())
            print(json.dumps({
                'id': request_id,
                'score': round(score, 6),
                'label': labels[top],
                'p': round(float(probabilities[top]), 6),
            }), flush=True)
        except Exception as error:  # noqa: BLE001 - a bad line must not kill the worker
            print(json.dumps({'id': request_id, 'error': type(error).__name__}), flush=True)
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
