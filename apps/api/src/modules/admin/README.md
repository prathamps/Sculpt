# admin

Admin panel API: separate admin sessions, user and project management, platform stats, audit log viewing, export and chain verification.

Entry: `admin.routes.ts`. Admin sessions use the `admin_token` cookie and never mix with user sessions.
