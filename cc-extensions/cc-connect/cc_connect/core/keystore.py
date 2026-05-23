"""Shared encrypted keystore reader — compatible with cc-feishu-bridge.

Reads from the same `~/.lark-channel/secrets.enc` file (AES-256-GCM + PBKDF2)
so cc-connect and cc-feishu-bridge share credentials without storing the
secret in plaintext in config.toml.

Keystore format (from cc-feishu-bridge):
  - Salt: ~/.lark-channel/.keystore.salt (32 raw bytes)
  - Store: ~/.lark-channel/secrets.enc (JSON, versioned)
  - Key derivation: PBKDF2-SHA256(hostname|username, salt, 100k iters, 32 bytes)
  - Cipher: AES-256-GCM
"""

from __future__ import annotations

import json
import os
import socket
from pathlib import Path
from typing import Any

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes

LARK_CHANNEL_DIR = Path.home() / ".lark-channel"
KEYSTORE_SALT_FILE = LARK_CHANNEL_DIR / ".keystore.salt"
SECRETS_FILE = LARK_CHANNEL_DIR / "secrets.enc"
PBKDF2_ITER = 100_000
KEY_LEN = 32  # AES-256
IV_LEN = 12   # GCM standard
TAG_LEN = 16  # GCM auth tag


class Keystore:
    """Read shared secrets from the cc-feishu-bridge encrypted keystore."""

    def __init__(self, store_path: str | Path = SECRETS_FILE) -> None:
        self._store_path = Path(store_path)
        self._salt: bytes | None = None
        self._key: bytes | None = None

    def _load_salt(self) -> bytes:
        if self._salt is not None:
            return self._salt
        salt_path = self._store_path.parent / ".keystore.salt"
        self._salt = salt_path.read_bytes()
        if len(self._salt) != KEY_LEN:
            raise ValueError(f"expected {KEY_LEN}-byte salt, got {len(self._salt)}")
        return self._salt

    def _derive_key(self) -> bytes:
        if self._key is not None:
            return self._key
        seed = f"{socket.gethostname()}|{os.environ.get('USER', os.environ.get('USERNAME', ''))}"
        salt = self._load_salt()
        kdf = PBKDF2HMAC(
            algorithm=hashes.SHA256(),
            length=KEY_LEN,
            salt=salt,
            iterations=PBKDF2_ITER,
        )
        self._key = kdf.derive(seed.encode("utf-8"))
        return self._key

    def get_secret(self, app_id: str) -> str | None:
        """Decrypt and return the secret for the given app_id, or None."""
        key = self._derive_key()
        store = _load_store(self._store_path)
        entry = store.get("entries", {}).get(f"app-{app_id}")
        if entry is None:
            return None

        iv = _b64decode(entry["iv"])
        data = _b64decode(entry["data"])
        tag = _b64decode(entry["tag"])

        if len(iv) != IV_LEN:
            raise ValueError(f"invalid IV length: {len(iv)}")
        if len(tag) != TAG_LEN:
            raise ValueError(f"invalid tag length: {len(tag)}")

        ciphertext = data + tag
        aesgcm = AESGCM(key)
        plaintext = aesgcm.decrypt(iv, ciphertext, None)
        return plaintext.decode("utf-8")

    def list_ids(self) -> list[str]:
        """List stored secret IDs (for debugging / discovery)."""
        store = _load_store(self._store_path)
        return list(store.get("entries", {}).keys())


def _load_store(path: Path) -> dict[str, Any]:
    try:
        return json.loads(path.read_bytes())
    except FileNotFoundError:
        return {"version": 1, "entries": {}}


def _b64decode(s: str) -> bytes:
    """Decode standard base64 (no padding validation, as Node produces)."""
    import base64
    return base64.b64decode(s)
