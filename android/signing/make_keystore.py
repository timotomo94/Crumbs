#!/usr/bin/env python3
"""Make the app's signing keystore from a passphrase.

Android only installs an update over an app when both are signed by the same certificate.
So the certificate must be the same in every build, and its key must stay secret.

Here the key is not stored anywhere. It is worked out from one passphrase, which lives only as
an encrypted secret in the repository's GitHub settings. The same passphrase always gives
exactly the same key and the same certificate, byte for byte; a different passphrase gives a
different app signer. Nothing in this file or this repository is secret.

  CRUMBS_SIGNING_PASSPHRASE=... python3 make_keystore.py out.p12

writes the keystore to out.p12 and prints two lines: the keystore's password, and the
certificate's SHA-256 fingerprint.
"""
import datetime
import hashlib
import os
import sys

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import NameOID

MIN_LENGTH = 20
ROUNDS = 1_000_000  # makes guessing a passphrase slow
P256_ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551


def derive(passphrase: str, purpose: bytes, length: int) -> bytes:
    return hashlib.pbkdf2_hmac('sha256', passphrase.encode('utf-8'), b'crumbs-android-signing-v1/' + purpose, ROUNDS, length)


def main() -> int:
    passphrase = os.environ.get('CRUMBS_SIGNING_PASSPHRASE', '').strip()
    if len(passphrase) < MIN_LENGTH:
        print(f'CRUMBS_SIGNING_PASSPHRASE is missing or shorter than {MIN_LENGTH} characters.', file=sys.stderr)
        return 1
    if len(sys.argv) != 2:
        print('usage: make_keystore.py OUT.p12', file=sys.stderr)
        return 1

    # The private key is a number below the curve's order; 48 bytes make the choice even.
    secret = int.from_bytes(derive(passphrase, b'key', 48), 'big') % (P256_ORDER - 1) + 1
    key = ec.derive_private_key(secret, ec.SECP256R1())

    # Every field of the certificate is fixed, and the signature on it is the deterministic kind
    # (RFC 6979), so the certificate comes out identical every time.
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'Crumbs')])
    certificate = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(1)
        .not_valid_before(datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc))
        .not_valid_after(datetime.datetime(2126, 1, 1, tzinfo=datetime.timezone.utc))
        .sign(key, hashes.SHA256(), ecdsa_deterministic=True)
    )

    # The keystore file only lives for one build; its password is derived too, so nothing is typed.
    password = derive(passphrase, b'keystore-password', 24).hex()
    keystore = pkcs12.serialize_key_and_certificates(
        b'crumbs', key, certificate, None, serialization.BestAvailableEncryption(password.encode('ascii')))
    with open(os.open(sys.argv[1], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'wb') as out:
        out.write(keystore)

    print(password)
    print(certificate.fingerprint(hashes.SHA256()).hex(':'))
    return 0


if __name__ == '__main__':
    sys.exit(main())
