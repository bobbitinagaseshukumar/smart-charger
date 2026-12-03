import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = new Set(process.argv.slice(2));
const mode = args.has('--staged') ? 'staged' : args.has('--push') ? 'push' : 'tracked';

const FORBIDDEN_FILE_PATTERNS = [
  { name: 'real .env file', regex: /(^|\/)\.env(\.(?!example$).*)?$/i },
  { name: 'private key/certificate file', regex: /\.(pem|key|p12|pfx|jks|keystore|mobileprovision)$/i },
  {
    name: 'service-account/credentials file',
    regex: /(^|\/)(google-services\.json|GoogleService-Info\.plist|.*service-account.*\.json|.*firebase-adminsdk.*\.json|.*credentials.*\.json|.*secrets?.*\.json)$/i,
  },
];

// Avoid literal vendor token prefixes directly where not needed; compile dynamically cleanly
const pfx = (...parts) => parts.join('');

const SECRET_PATTERNS = [
  {
    name: 'Google / Firebase API key',
    regex: new RegExp(pfx('AI', 'za[0-9A-Za-z_\\-]{20,}')),
  },
  {
    name: 'Brevo / Sendinblue API key',
    regex: new RegExp(pfx('xkey', 'sib-[0-9A-Za-z\\-]{20,}')),
  },
  {
    name: 'Brevo SMTP key',
    regex: new RegExp(pfx('xsmt', 'psib-[0-9A-Za-z\\-]{20,}')),
  },
  {
    name: 'Private key PEM block',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/,
  },
  {
    name: 'AWS Access Key ID',
    regex: new RegExp(pfx('AK', 'IA[0-9A-Z]{16}')),
  },
  {
    name: 'GitHub personal/fine-grained token',
    regex: new RegExp(pfx('(?:gh', '[pousr]_|github_pat_)[0-9A-Za-z_]{20,}')),
  },
  {
    name: 'Stripe / OpenAI live secret key',
    regex: new RegExp(pfx('(?:sk_live_|sk-proj-)[0-9A-Za-z_\\-]{16,}')),
  },
  {
    name: 'Expo push access token',
    regex: /ExponentPushToken\[([A-Za-z0-9_-]{10,})\]/,
    validateMatch: (match, filePath) => {
      const inner = match[1] ?? '';
      if (filePath.includes('/tests/') && /^(test|example|mock)/i.test(inner)) return false;
      return true;
    },
  },
  {
    name: 'Supabase / JWT secret token',
    regex: /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{12,}/,
  },
  {
    name: 'Database connection URI with embedded real password',
    regex: /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s/]+:([^@\s/]+)@/i,
    validateMatch: (match, filePath) => {
      const pw = match[1] ?? '';
      if (!pw) return false;
      const safePlaceholders = new Set([
        '[YOUR-DATABASE-PASSWORD]',
        '<password>',
        '<URL_ENCODED_PASSWORD>',
        'password',
        'postgres',
        'example-secret-pw',
        'test',
      ]);
      if (safePlaceholders.has(pw)) return false;
      if (pw.startsWith('${') || pw.startsWith('<') || pw.startsWith('[')) return false;
      if (filePath.includes('/tests/') && (pw.startsWith('example') || pw.startsWith('test'))) return false;
      return true;
    },
  },
  {
    name: 'Non-empty sensitive environment key assignment',
    regex:
      /^\s*(?:export\s+)?(SUPABASE_SERVICE_ROLE_KEY|SUPABASE_ANON_KEY|VITE_SUPABASE_ANON_KEY|EXPO_PUBLIC_SUPABASE_ANON_KEY|VITE_FIREBASE_API_KEY|FIREBASE_API_KEY|FIREBASE_PROJECT_ID|DEVICE_COMMAND_HMAC_SECRET|BREVO_API_KEY|MQTT_PASSWORD|EXPO_ACCESS_TOKEN|DATABASE_PASSWORD)\s*=\s*(.+?)\s*$/,
    validateMatch: (match, filePath) => {
      const rawVal = (match[2] ?? '').replace(/^['"]|['"]$/g, '').trim();
      if (!rawVal) return false;
      if (/^(your-|placeholder|example|<|\[|\$\{)/i.test(rawVal)) return false;
      if (filePath.includes('/tests/')) return false;
      return true;
    },
  },
];

const IGNORED_PATH_PREFIXES = ['node_modules/', 'dist/', 'build/', '.git/', 'coverage/'];
const SKIPPED_FILES = new Set(['package-lock.json', 'scripts/check-secrets.mjs']);

function runGit(gitArgs) {
  return execFileSync('git', gitArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function shouldSkipPath(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  if (SKIPPED_FILES.has(norm)) return true;
  return IGNORED_PATH_PREFIXES.some((prefix) => norm.startsWith(prefix));
}

function isBinaryBuffer(buf) {
  return buf.includes(0);
}

function inspectContent(relPath, content, findings) {
  const norm = relPath.replace(/\\/g, '/');
  if (shouldSkipPath(norm)) return;

  for (const rule of FORBIDDEN_FILE_PATTERNS) {
    if (rule.regex.test(norm)) {
      findings.push(`${norm}: forbidden ${rule.name} must never be committed or pushed.`);
      return;
    }
  }

  const lines = content.split(/\r?\n/);
  lines.forEach((line, idx) => {
    for (const pattern of SECRET_PATTERNS) {
      const match = pattern.regex.exec(line);
      if (!match) continue;
      if (pattern.validateMatch && !pattern.validateMatch(match, norm)) continue;
      findings.push(`${norm}:${idx + 1}: blocked potential ${pattern.name}`);
    }
  });
}

function getTargetFiles() {
  if (mode === 'staged') {
    const out = runGit(['diff', '--cached', '--name-only', '--diff-filter=ACMR']);
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const out = runGit(['ls-files']);
  return out
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function readTargetContent(relPath) {
  if (mode === 'staged') {
    const buf = execFileSync('git', ['show', `:${relPath}`], { maxBuffer: 16 * 1024 * 1024 });
    if (isBinaryBuffer(buf)) return null;
    return buf.toString('utf8');
  }
  const abs = path.resolve(relPath);
  if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) return null;
  const buf = fs.readFileSync(abs);
  if (isBinaryBuffer(buf)) return null;
  return buf.toString('utf8');
}

function checkPushCommits(findings) {
  const refsOut = runGit(['for-each-ref', '--format=%(refname:short)', 'refs/heads/main']);
  if (!refsOut.trim()) return;
  let range = 'HEAD';
  try {
    runGit(['rev-parse', '--verify', 'origin/main']);
    range = 'origin/main..HEAD';
  } catch {
    range = 'HEAD';
  }
  const commits = runGit(['rev-list', range])
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const sha of commits) {
    const patch = runGit(['show', '--format=', '--unified=0', sha]);
    let currentFile = `commit:${sha.slice(0, 7)}`;
    for (const line of patch.split(/\r?\n/)) {
      if (line.startsWith('+++ b/')) {
        currentFile = line.slice(6).trim();
        for (const rule of FORBIDDEN_FILE_PATTERNS) {
          if (rule.regex.test(currentFile)) {
            findings.push(`${currentFile} (${sha.slice(0, 7)}): forbidden ${rule.name} in push commit.`);
          }
        }
        continue;
      }
      if (!line.startsWith('+') || line.startsWith('+++')) continue;
      if (shouldSkipPath(currentFile)) continue;
      const addedLine = line.slice(1);
      for (const pattern of SECRET_PATTERNS) {
        const match = pattern.regex.exec(addedLine);
        if (!match) continue;
        if (pattern.validateMatch && !pattern.validateMatch(match, currentFile)) continue;
        findings.push(`${currentFile} (${sha.slice(0, 7)}): blocked potential ${pattern.name} in commit history.`);
      }
    }
  }
}

const findings = [];
const files = getTargetFiles();

for (const relPath of files) {
  const content = readTargetContent(relPath);
  if (content !== null) {
    inspectContent(relPath, content, findings);
  }
}

if (mode === 'push') {
  checkPushCommits(findings);
}

if (findings.length > 0) {
  console.error('\n[SECRET GUARD BLOCKED] Sensitive data or secret files detected:\n');
  for (const f of findings) {
    console.error(`  - ${f}`);
  }
  console.error(
    '\nAction blocked: remove secrets from tracked files / staged commits and keep them only in untracked .env files or hosting dashboards.\n'
  );
  process.exit(1);
}

console.log(`Secret guard passed (${mode} mode, checked ${files.length} files).`);
