import http from 'http';
import zlib from 'zlib';
import express, { Request, Response } from 'express';
import axios from 'axios';
import { httpCompression } from '../common/middleware/compression';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    process.exit(1);
  }
  console.log(`✅ Passed: ${message}`);
}

async function runCompressionTests() {
  console.log('🧪 Starting HTTP Compression Middleware Self-Checks...\n');

  const app = express();
  app.use(httpCompression);

  // Generate a test payload > 1KB
  const largeObject = {
    message: 'compression-test-payload',
    items: Array.from({ length: 150 }, (_, i) => ({
      id: i,
      name: `Device-${i}`,
      description: `Sensor reading telemetry data chunk for verification ${i}`,
      timestamp: new Date().toISOString(),
    })),
  };
  const largePayloadString = JSON.stringify(largeObject);
  const largePayloadBytes = Buffer.byteLength(largePayloadString);

  // Sub-1KB payload
  const smallObject = { status: 'OK', ping: 'pong' };
  const smallPayloadString = JSON.stringify(smallObject);
  const smallPayloadBytes = Buffer.byteLength(smallPayloadString);

  assert(largePayloadBytes > 1024, `Large payload size (${largePayloadBytes} bytes) exceeds 1024 threshold`);
  assert(smallPayloadBytes < 1024, `Small payload size (${smallPayloadBytes} bytes) is below 1024 threshold`);

  app.get('/test/large', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json');
    res.status(200).send(largePayloadString);
  });

  app.get('/test/small', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json');
    res.status(200).send(smallPayloadString);
  });

  app.get('/test/sse', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.status(200).send('data: ' + largePayloadString + '\n\n');
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as any;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // -------------------------------------------------------------
    // Test 1: Negotiates Brotli ('br') when client supports br
    // -------------------------------------------------------------
    console.log('--- Test 1: Negotiates Brotli when client includes br ---');
    const brRes = await axios.get(`${baseUrl}/test/large`, {
      headers: { 'Accept-Encoding': 'gzip, deflate, br' },
      decompress: false,
      responseType: 'arraybuffer',
    });
    assert(brRes.status === 200, 'HTTP 200 returned');
    assert(brRes.headers['content-encoding'] === 'br', `Content-Encoding is 'br', got: ${brRes.headers['content-encoding']}`);
    assert(
      typeof brRes.headers['vary'] === 'string' && brRes.headers['vary'].includes('Accept-Encoding'),
      `Vary header includes Accept-Encoding, got: ${brRes.headers['vary']}`
    );
    const decompressedBr = zlib.brotliDecompressSync(Buffer.from(brRes.data)).toString('utf-8');
    assert(decompressedBr === largePayloadString, 'Decompressed Brotli body matches original uncompressed payload exactly');
    const brWireBytes = Buffer.from(brRes.data).length;
    assert(brWireBytes < largePayloadBytes, `Brotli wire bytes (${brWireBytes}) < raw bytes (${largePayloadBytes})`);

    // -------------------------------------------------------------
    // Test 2: Falls back to Gzip when client only supports gzip
    // -------------------------------------------------------------
    console.log('--- Test 2: Falls back to Gzip when br is not supported ---');
    const gzipRes = await axios.get(`${baseUrl}/test/large`, {
      headers: { 'Accept-Encoding': 'gzip, deflate' },
      decompress: false,
      responseType: 'arraybuffer',
    });
    assert(gzipRes.status === 200, 'HTTP 200 returned');
    assert(gzipRes.headers['content-encoding'] === 'gzip', `Content-Encoding is 'gzip', got: ${gzipRes.headers['content-encoding']}`);
    const decompressedGzip = zlib.gunzipSync(Buffer.from(gzipRes.data)).toString('utf-8');
    assert(decompressedGzip === largePayloadString, 'Decompressed Gzip body matches original uncompressed payload exactly');
    const gzipWireBytes = Buffer.from(gzipRes.data).length;
    assert(gzipWireBytes < largePayloadBytes, `Gzip wire bytes (${gzipWireBytes}) < raw bytes (${largePayloadBytes})`);

    // -------------------------------------------------------------
    // Test 3: Uncompressed (identity) when client sends identity or none
    // -------------------------------------------------------------
    console.log('--- Test 3: Respects identity / no compression ---');
    const identityRes = await axios.get(`${baseUrl}/test/large`, {
      headers: { 'Accept-Encoding': 'identity' },
      decompress: false,
      responseType: 'arraybuffer',
    });
    assert(identityRes.status === 200, 'HTTP 200 returned');
    assert(!identityRes.headers['content-encoding'], 'No Content-Encoding header set for identity');
    const rawBody = Buffer.from(identityRes.data).toString('utf-8');
    assert(rawBody === largePayloadString, 'Raw uncompressed body received correctly');

    // -------------------------------------------------------------
    // Test 4: Sub-1KB payload threshold (skips compression)
    // -------------------------------------------------------------
    console.log('--- Test 4: Enforces 1KB threshold (skips compressing small responses) ---');
    const smallRes = await axios.get(`${baseUrl}/test/small`, {
      headers: { 'Accept-Encoding': 'gzip, deflate, br' },
      decompress: false,
      responseType: 'arraybuffer',
    });
    assert(smallRes.status === 200, 'HTTP 200 returned');
    assert(
      !smallRes.headers['content-encoding'],
      `Small payload (<1KB) remains uncompressed, got: ${smallRes.headers['content-encoding'] || 'identity'}`
    );
    assert(Buffer.from(smallRes.data).length === smallPayloadBytes, 'Received exact uncompressed byte length');

    // -------------------------------------------------------------
    // Test 5: Client opt-out via x-no-compression header
    // -------------------------------------------------------------
    console.log('--- Test 5: Client opt-out via x-no-compression header ---');
    const optOutRes = await axios.get(`${baseUrl}/test/large`, {
      headers: {
        'Accept-Encoding': 'gzip, deflate, br',
        'x-no-compression': '1',
      },
      decompress: false,
      responseType: 'arraybuffer',
    });
    assert(optOutRes.status === 200, 'HTTP 200 returned');
    assert(
      !optOutRes.headers['content-encoding'],
      `Opt-out payload remains uncompressed, got: ${optOutRes.headers['content-encoding'] || 'identity'}`
    );
    assert(Buffer.from(optOutRes.data).length === largePayloadBytes, 'Full uncompressed bytes returned without compression');

    // -------------------------------------------------------------
    // Test 6: Server-Sent Events (SSE) bypasses compression
    // -------------------------------------------------------------
    console.log('--- Test 6: Server-Sent Events (text/event-stream) bypasses compression ---');
    const sseRes = await axios.get(`${baseUrl}/test/sse`, {
      headers: { 'Accept-Encoding': 'gzip, deflate, br' },
      decompress: false,
      responseType: 'arraybuffer',
    });
    assert(sseRes.status === 200, 'HTTP 200 returned');
    assert(
      !sseRes.headers['content-encoding'],
      `SSE response is not compressed, got: ${sseRes.headers['content-encoding'] || 'identity'}`
    );

    console.log('\n🎉 All HTTP Compression tests passed with 100% assertions!');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

runCompressionTests().catch((err) => {
  console.error('❌ Compression test failed:', err);
  process.exit(1);
});
