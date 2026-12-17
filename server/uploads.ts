import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';

// A JSON request must never be able to supply a bridge-local source path.
export const staged = Symbol('staged uploads');

export async function withUploads<T>(req: IncomingMessage, create: (body: Record<string, unknown> & { [staged]: string[] }) => Promise<T>) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 33 * 1024 * 1024) throw new Error('upload request exceeds 33 MiB');
    chunks.push(chunk);
  }
  const form = await new Response(new Uint8Array(Buffer.concat(chunks)), {
    headers: { 'content-type': req.headers['content-type']! },
  }).formData();
  const body = JSON.parse(String(form.get('options')));
  const dir = form.get('destination');
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid create options');
  if (body.command?.trim()) throw new Error('Use sandbox exec after uploading files');
  if (typeof dir !== 'string' || !/^\/(?:[\w.@-]+\/)*[\w.@-]*$/.test(dir) || dir.split('/').includes('..')) {
    throw new Error('Expected an absolute destination without traversal');
  }
  const files = form.getAll('files');
  if (!files.length || files.length > 32) throw new Error('Choose 1–32 files');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'os-create-'));
  try {
    const specs: string[] = [];
    let total = 0;
    for (const file of files) {
      if (typeof file === 'string' || !/^[\p{L}\p{N}_.@ +()-]{1,128}$/u.test(file.name) || /^\.{1,2}$/.test(file.name)) {
        throw new Error('Invalid upload filename');
      }
      total += file.size;
      if (total > 32 * 1024 * 1024) throw new Error('Files exceed 32 MiB');
      const local = path.join(root, file.name);
      await fs.writeFile(local, new Uint8Array(await file.arrayBuffer()), { mode: 0o600, flag: 'wx' });
      specs.push(local + ':' + dir.replace(/\/?$/, '/'));
    }
    return await create({ ...body, [staged]: specs });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}
