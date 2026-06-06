import { describe, it, expect, vi, beforeEach } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AccountManager } from '../../src/account-manager.js';
import { registerSendingTools } from '../../src/tools/sending.js';
import { ImapAdapter } from '../../src/providers/imap/adapter.js';
import type { EmailProvider } from '../../src/providers/provider.js';

// Reuse the same handler-extraction trick as sending.test.ts
function callTool(server: McpServer, toolName: string, args: Record<string, unknown>) {
  const tools = (server as any)._registeredTools as Record<string, { handler: Function }>;
  const tool = tools[toolName];
  if (!tool) throw new Error(`Tool ${toolName} not registered`);
  return tool.handler(args, {}) as Promise<{ content: Array<{ text: string }> }>;
}

describe('threaded draft create (patch verification)', () => {
  // --- Half 1: the TOOL must forward inReplyTo/references through real zod validation ---
  it('email_draft_create forwards inReplyTo/references to provider.createDraft', async () => {
    const server = new McpServer({ name: 'test', version: '0.0.1' });
    const createDraft = vi.fn().mockResolvedValue({ id: 'draft-1' });
    const provider = { createDraft } as unknown as EmailProvider;
    const accountManager = { getProvider: vi.fn().mockResolvedValue(provider) } as unknown as AccountManager;
    registerSendingTools(server, accountManager);

    await callTool(server, 'email_draft_create', {
      accountId: 'acct-1',
      to: [{ email: 'alice@example.com' }],
      subject: 'Re: Lunch',
      body: { text: 'Sounds good' },
      inReplyTo: '<orig-1@mail.example.com>',
      references: ['<orig-1@mail.example.com>'],
    });

    // Pre-patch the schema omits these fields, so McpServer's zod validation
    // STRIPS them and createDraft is called without threading params -> FAILS here.
    expect(createDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        inReplyTo: '<orig-1@mail.example.com>',
        references: ['<orig-1@mail.example.com>'],
      }),
    );
  });

  // --- Half 2: the PROVIDER must write those headers into the APPENDed draft MIME ---
  it('ImapAdapter.createDraft writes In-Reply-To/References into the draft message', async () => {
    let captured = '';
    const fakeClient = {
      append: vi.fn(async (_folder: string, raw: string) => {
        captured = raw;
        return { uid: 42 };
      }),
    };
    const adapter = new ImapAdapter();
    (adapter as any).email = 'me@icloud.com';
    (adapter as any).client = fakeClient;

    await adapter.createDraft({
      to: [{ email: 'alice@example.com' }],
      subject: 'Re: Lunch',
      body: { text: 'Sounds good' },
      inReplyTo: '<orig-1@mail.example.com>',
      references: ['<orig-1@mail.example.com>'],
    });

    expect(fakeClient.append).toHaveBeenCalledWith('Drafts', expect.any(String), ['\\Draft', '\\Seen']);
    expect(captured).toContain('In-Reply-To: <orig-1@mail.example.com>');
    expect(captured).toContain('References: <orig-1@mail.example.com>');
  });
});
