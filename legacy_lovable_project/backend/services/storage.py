import json
import re
import shutil
import uuid
from pathlib import Path
from backend.utils.validation import ApiError


def identifier(value):
    if not isinstance(value, str) or not re.fullmatch(r'[a-f0-9]{32}', value):
        raise ApiError('Invalid dataset identifier.')
    return value


def folder(root, owner, dataset, must_exist=True):
    path = Path(root) / identifier(owner) / identifier(dataset)
    if must_exist and not (path / 'metadata.json').exists():
        raise ApiError('Dataset not found in this session.', 404)
    return path


def write_json(path, value):
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(value, allow_nan=False), encoding='utf-8')
    temp.replace(path)


def read_json(path, default=None):
    return json.loads(path.read_text()) if path.exists() else default


def save_dataset(root, owner, frame, metadata, raw):
    dataset = uuid.uuid4().hex
    path = folder(root, owner, dataset, False)
    path.mkdir(parents=True)
    metadata['id'] = dataset
    (path / 'upload.csv').write_bytes(raw)
    frame.to_csv(path / 'normalized.csv', index=False)
    write_json(path / 'metadata.json', metadata)
    return metadata


def delete_dataset(path):
    shutil.rmtree(path)
