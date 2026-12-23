import logging
import os
import secrets
from datetime import datetime, timedelta
from typing import Optional
from jose import JWTError, jwt
# pyrefly: ignore [missing-import]
import bcrypt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session
from .database import get_db
from .models import User

log = logging.getLogger("fse.auth")

def _load_secret() -> str:
    """JWT signing key from the JWT_SECRET env var. Without one, a random key is made for this process only, so the
    API still starts, but every token becomes invalid when the API restarts (users have to sign in again)."""
    secret = (os.getenv("JWT_SECRET") or "").strip()
    if secret:
        return secret
    log.warning("!" * 72)
    log.warning("JWT_SECRET is not set: using a random signing key for this process. Sign-ins will NOT survive")
    log.warning("an API restart. Set JWT_SECRET in .env (e.g. `openssl rand -hex 32`).")
    log.warning("!" * 72)
    print("WARNING: JWT_SECRET is not set; using a random per-process signing key. Tokens will not survive a restart.",
          flush=True)
    return secrets.token_urlsafe(48)

SECRET_KEY = _load_secret()
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7 # 1 week

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="api/login")

def verify_password(plain_password: str, hashed_password: str):
    # bcrypt only uses the first 72 bytes (older versions truncated silently, bcrypt 5 raises): truncate, so long
    # passwords don't 500 and accounts made under the old behaviour still match.
    try:
        return bcrypt.checkpw(plain_password.encode('utf-8')[:72], hashed_password.encode('utf-8'))
    except ValueError:
        return False

def get_password_hash(password: str):
    return bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')

# Checked against when the username is unknown, so a login takes as long either way.
DUMMY_HASH = get_password_hash("not-a-real-password")

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None):
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(minutes=15)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt

def get_current_user(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM], options={"require_exp": True})
        username = payload.get("sub")
        if not isinstance(username, str) or not username:
            raise credentials_exception
    except JWTError:
        raise credentials_exception
    user = db.query(User).filter(User.username == username).first()
    if user is None:
        raise credentials_exception
    return user
