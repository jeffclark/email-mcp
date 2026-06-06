import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { AccountManager } from './account-manager.js';
import { registerAccountTools } from './tools/accounts.js';
import { registerReadingTools } from './tools/reading.js';
import { registerSendingTools } from './tools/sending.js';
import { registerOrganizingTools } from './tools/organizing.js';

export interface ServerResult {
  server: McpServer;
  accountManager: AccountManager;
}

export async function createServer(accountManager?: AccountManager): Promise<ServerResult> {
  const mgr = accountManager ?? new AccountManager();

  const server = new McpServer({
    name: 'email-mcp',
    version: '0.1.0',
  });

  // Safety: tools named in EMAIL_MCP_DISABLED_TOOLS (comma-separated) are never
  // registered, so they cannot be called regardless of host permission mode.
  // Used to hard-guarantee "never delete" (and draft-only) independent of runtime.
  const disabled = new Set(
    (process.env.EMAIL_MCP_DISABLED_TOOLS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  if (disabled.size > 0) {
    const registerTool = server.tool.bind(server);
    (server as any).tool = (name: string, ...rest: any[]) => {
      if (disabled.has(name)) {
        console.error(`[email-mcp] tool disabled via EMAIL_MCP_DISABLED_TOOLS: ${name}`);
        return undefined;
      }
      return (registerTool as any)(name, ...rest);
    };
  }

  // Register all tool groups
  registerAccountTools(server, mgr);
  registerReadingTools(server, mgr);
  registerSendingTools(server, mgr);
  registerOrganizingTools(server, mgr);

  return { server, accountManager: mgr };
}

export async function startServer(): Promise<void> {
  const { server } = await createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
