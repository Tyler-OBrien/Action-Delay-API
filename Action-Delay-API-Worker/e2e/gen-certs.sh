#!/bin/sh
# Throwaway CA + certificate for testsrv's TLS/HTTP3 listener (172.30.0.80). Only the e2e image trusts it.
set -e
cd "$(dirname "$0")"
mkdir -p certs && cd certs
cat > leaf.cnf <<'CNF'
[req]
distinguished_name = dn
prompt = no
[dn]
CN = adp-e2e-testsrv
[ext]
subjectAltName = IP:172.30.0.80, DNS:local.test
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
CNF
openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -days 30 -subj "/CN=adp-e2e-test-ca" \
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout leaf.key -out leaf.csr -config leaf.cnf 2>/dev/null
openssl x509 -req -in leaf.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out leaf.crt -days 30 -extfile leaf.cnf -extensions ext 2>/dev/null
openssl verify -CAfile ca.crt leaf.crt
