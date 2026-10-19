# agent-bridge

`sculpt-agent`: polls Sculpt with a personal access token, claims LOCAL agent runs, and runs Claude Code (`claude -p`) against the Sculpt MCP server with the run's own token. People's text goes to Claude Code over stdin, never on the command line.
