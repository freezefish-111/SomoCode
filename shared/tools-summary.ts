/** Human-readable one-line summary for a tool call. Shared by main process and renderer. */
export function summarizeToolCall(name: string, args: Record<string, unknown>): string {
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  switch (name) {
    case 'read_file': {
      const extra = args.start_line || args.end_line ? ` (lines ${args.start_line || 1}–${args.end_line || 'end'})` : '';
      return `Read ${str(args.path) || 'file'}${extra}`;
    }
    case 'write_file':
      return `Write ${str(args.path) || 'file'} (${str(args.content).length.toLocaleString()} chars)`;
    case 'edit_file':
      return `Edit ${str(args.path) || 'file'}`;
    case 'list_files':
      return `List files in ${str(args.path) || '.'}`;
    case 'search_files':
      return `Search "${str(args.pattern).slice(0, 60)}"${args.path ? ` in ${str(args.path)}` : ''}`;
    case 'run_command':
      return `Run: ${str(args.command).replace(/\s+/g, ' ').slice(0, 140)}`;
    case 'fetch_url':
      return `Fetch ${str(args.url).slice(0, 160)}`;
    case 'save_snapshot':
      return `Save snapshot${args.label ? ` “${str(args.label).slice(0, 60)}”` : ''}`;
    case 'list_snapshots':
      return 'List snapshots';
    default:
      return name;
  }
}
