#!/usr/bin/env node

// Simple test to verify the MCP server can list its tools
import { spawn } from 'child_process';

const child = spawn('node', ['dist/index.js'], {
  cwd: '/home/claude/relica-mcp',
  stdio: ['pipe', 'pipe', 'inherit'],
  env: {
    ...process.env,
    RELICA_BASE_URL: 'http://localhost:3000',
  },
});

// Send a ListTools request
const request = {
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/list',
  params: {},
};

child.stdin.write(JSON.stringify(request) + '\n');

child.stdout.on('data', (data) => {
  const lines = data.toString().split('\n');
  for (const line of lines) {
    if (line.trim()) {
      try {
        const response = JSON.parse(line);
        if (response.result && response.result.tools) {
          console.log(`\n✅ MCP Server working! Found ${response.result.tools.length} tools:\n`);
          response.result.tools.forEach((tool, i) => {
            console.log(`${i + 1}. ${tool.name} - ${tool.description}`);
          });
          child.kill();
          process.exit(0);
        }
      } catch (e) {
        // Skip non-JSON lines
      }
    }
  }
});

setTimeout(() => {
  console.error('❌ Timeout waiting for response');
  child.kill();
  process.exit(1);
}, 5000);
