#!/usr/bin/env python3
"""Prepare A:M for the private service. Requires openpyxl and cryptography locally.

Only ciphertext is written. The recipient's private key never leaves the service.
Do not add the source workbook or extracted rows to the repository.
"""
import argparse
import base64
import json
import os
import re
import uuid
from pathlib import Path
import openpyxl
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

FIELDS = ['lastName', 'fatherName', 'motherName', 'phase', 'address', 'addressNumber',
          'homePhone', 'fatherCell', 'fatherText', 'motherCell', 'motherText', 'fatherEmail', 'motherEmail']
HEADERS = ['Last Name', "Father's Name", "Mother's Name", 'Phase', 'Address', 'Address Number',
           'House Number', 'Father Cell', 'Text?', 'Mother Cell', 'Text?', 'Email Address Father', 'Email Address Mother']

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workbook', type=Path)
    parser.add_argument('recipient', type=Path, help='Public recipient JSON from the private service deployment check')
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    sheet = openpyxl.load_workbook(args.workbook, data_only=True, read_only=True).worksheets[0]
    header = [str(cell.value or '').strip() for cell in next(sheet.iter_rows(max_row=1, max_col=13))]
    if header != HEADERS:
        raise ValueError('Use the original phone book headings A:M.')
    rows = []
    for cells in sheet.iter_rows(min_row=2, max_col=13, values_only=True):
        values = ['' if value is None else str(value).strip() for value in cells]
        if not any(values):
            continue
        if any(len(value) > 500 or re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', value) for value in values):
            raise ValueError('A field is too long or invalid.')
        row = dict(zip(FIELDS, values))
        if len(json.dumps(row, ensure_ascii=False).encode()) > 6000:
            raise ValueError('A record is too long.')
        rows.append(row)
    if not 1 <= len(rows) <= 2000:
        raise ValueError('Use 1 to 2,000 populated entries.')
    recipient = json.loads(args.recipient.read_text())
    if recipient['algorithm'] != 'RSA-OAEP-256+A256GCM':
        raise ValueError('Unknown recipient algorithm.')
    public = serialization.load_der_public_key(base64.b64decode(recipient['publicKey'], validate=True))
    if public.key_size != 3072:
        raise ValueError('Use the service recipient key.')
    key, iv, seed_id = AESGCM.generate_key(bit_length=256), os.urandom(12), str(uuid.uuid4())
    plaintext = json.dumps({'rows': rows}, ensure_ascii=False, separators=(',', ':')).encode()
    ciphertext = AESGCM(key).encrypt(iv, plaintext, seed_id.encode())
    wrapped = public.encrypt(key, padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    enc = lambda value: base64.b64encode(value).decode()
    seed = dict(id=seed_id, iv=enc(iv), wrappedKey=enc(wrapped), ciphertext=enc(ciphertext))
    args.output.write_text('// Encrypted initial phone book import. Private recipient key is held only by the service.\nexport default ' + json.dumps(seed, separators=(',', ':')) + ';\n')
    print(f'Encrypted {len(rows)} entries from A:M. No plaintext file was written.')

if __name__ == '__main__':
    main()
