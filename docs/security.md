# Security and post-quantum support

cmdr is built for work where the machine, the network and the code all matter:
security review, red-team engagements, incident response. That shapes three
things — how it talks to the network, what it can do for a crypto task, and what
it admits it cannot do.

## What "post-quantum" means here

Three layers, separately honest:

| Layer | State | How |
| --- | --- | --- |
| Transport | prefers hybrid PQC | TLS 1.3 with `X25519MLKEM768` first, read back off the socket, not assumed |
| Key encapsulation | ML-KEM-512/768/1024 | through the OpenSSL binary on the machine when it provides FIPS 203 |
| Signatures | Ed25519, RSA-PSS, ECDSA, ML-DSA | ML-DSA (FIPS 204) through the OpenSSL binary, sign and verify |

`cmdr pqc status` prints exactly what this machine can do. On a runtime whose
OpenSSL has no hybrid group, it says so and `web_fetch` falls back to classical
TLS 1.3 — the request still happens, and the response line says which transport
carried it.

```bash
cmdr pqc status                 # capability report; exit 1 when nothing is available
cmdr pqc probe example.com      # what a host negotiates: protocol, group, certificate
cmdr pqc cbom .                 # CycloneDX 1.6 cryptography bill of materials
```

## Transport

`src/security/pqc.ts` builds TLS options with `minVersion: 'TLSv1.3'` and a group
preference list, and `web_fetch` uses them for every https request. The tool
annotates its own output with the negotiated protocol and group:

```
[200] text/html · TLSv1.3/X25519MLKEM768 pqc
```

A probe is the same handshake shape, so "cmdr asks for PQC" and "this host offers
it" are one code path, and `cmdr pqc probe` is how you check the other end.

## ML-KEM

Where Node exposes no ML-KEM API (Node 22 today), `mlKemKeygen`,
`mlKemEncapsulate` and `mlKemDecapsulate` shell out to the `openssl` binary,
which is native to the machine rather than a library added to the repo. Key
material is written to a fresh directory with mode 0600 and removed in a
`finally` block, and the private key is never logged.

The tests skip themselves when the binary cannot do it, so a machine without
PQC fails nothing — it just reports less.

## ML-DSA

OpenSSL 3.5+ carries ML-DSA as a provider algorithm, and the binary on this
machine does. `mlDsaKeygen`, `mlDsaSign` and `mlDsaVerify` shell out to it with
`pkeyutl -rawin` (FIPS 204 signs the message itself, not a prehashed digest),
write the key material to a fresh 0600 directory and remove it in `finally`.

```bash
cmdr pqc status                  # reports ML-DSA-44/65/87 when the binary has them
```

The round trip is tested on every run: keygen, sign, verify, a tampered message
that must fail and a tampered signature that must fail. When the binary has no
ML-DSA, the tool says so rather than faking a key pair — that is the one thing
worse than a missing checkbox.

## For a crypto task

The `crypto` tool gives an agent the primitives, not a menu:

```
hash · hmac · random · sign · verify · pqc · tls_probe
mlkem_keygen · mlkem_encaps · mlkem_decaps
mldsa_keygen · mldsa_sign · mldsa_verify
```

`cmdr --toolsets security` loads it with read-only file access, grep, glob and
the web tools — a review posture: look, hash, probe, report, without write
access to the code under review.

## CBOM

`cmdr pqc cbom <path>` scans source for evidence of weak cryptography (MD5,
SHA-1, RC4, DES, ECB, a fixed IV, `Math.random` feeding a token, TLS verification
disabled, unsafe deserialisation), and writes `cbom.json` in CycloneDX 1.6 with
`cryptographic-asset` components plus the runtime's PQC record.

It is a grep with judgement, and the output says so: findings carry file and
line for a human to read. Severity is not a verdict — `Math.random` in a spinner
is a `low`, and the same call feeding a session token is not.

## What is not claimed

- No ML-DSA signing, because Node does not expose it. Reported as unavailable.
- No PQC in the provider HTTP client beyond TLS: a provider that does not offer a
  hybrid group gets a classical handshake, and the transport note says which.
- The CBOM scan is single-file: it does not follow a key from generation to use.

## Reporting a problem

If you find a security issue in cmdr, open a private advisory on the repository
rather than a public issue.
