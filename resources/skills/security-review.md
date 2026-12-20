---
name: Security Review
description: Audit code and configuration for common vulnerabilities, secret leaks, and unsafe defaults.
enabled: true
tags: [security, audit, owasp]
builtin: true
---

# Security Review

Use this skill when reviewing code, authentication flows, APIs, file handling, or configuration for security risks.

## Checklist

1. **Secrets and credentials**
   - API keys, tokens, passwords, private keys hardcoded or logged.
   - `.env` files or credential stores accidentally tracked or bundled.
   - Secrets echoed in error messages or sent to analytics.
2. **Injection**
   - Shell: user input concatenated into commands; prefer argument arrays and allowlists.
   - SQL: string-built queries; require parameterized statements.
   - HTML/DOM: unescaped user content; watch `dangerouslySetInnerHTML`, `innerHTML`, `eval`, dynamic `Function`.
   - Paths: `..` traversal, absolute paths from untrusted input, symlink escapes; normalize and verify the resolved path stays inside the allowed root.
3. **Authentication and authorization**
   - Missing or inconsistent permission checks on every sensitive route.
   - Weak session handling, predictable tokens, missing expiry, tokens stored in URLs.
   - Privilege escalation through mass assignment or client-supplied role fields.
4. **Data handling**
   - Overly broad CORS, permissive CSP, disabled TLS verification.
   - Sensitive data written to logs, temp files, or caches.
   - Unsafe deserialization of untrusted data.
5. **Dependencies and configuration**
   - Known-vulnerable or abandoned packages, overly broad dependency versions.
   - Debug modes, default passwords, or open bind addresses (`0.0.0.0`) left enabled.

## Reporting

List each finding with severity (Critical / High / Medium / Low), location, a realistic attack scenario, and a concrete remediation. Be precise and avoid fear-mongering; distinguish confirmed issues from hardening suggestions. Never include real secret values in your report — redact them.
