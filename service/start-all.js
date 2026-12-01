const path = require('path');
const { spawn } = require('child_process');

const SERVICES = [
  { name: 'user-service', script: path.join(__dirname, 'user-service', 'index.js') },
  { name: 'product-service', script: path.join(__dirname, 'product-service', 'index.js') },
  { name: 'order-service', script: path.join(__dirname, 'order-service', 'index.js') },
  { name: 'api-gateway', script: path.join(__dirname, 'api-gateway', 'index.js') }
];

const children = [];
let shuttingDown = false;

function prefixOutput(stream, label, writeFn) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (line.trim()) writeFn(`[${label}] ${line}`);
    }
  });
}

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n🛑 Menghentikan semua service (${signal})...`);
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(0), 500);
}

for (const svc of SERVICES) {
  const child = spawn(process.execPath, [svc.script], {
    cwd: path.resolve(__dirname, '..'),
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  prefixOutput(child.stdout, svc.name, console.log);
  prefixOutput(child.stderr, svc.name, console.error);

  child.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[${svc.name}] berhenti dengan kode ${code}`);
    }
  });

  children.push(child);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
