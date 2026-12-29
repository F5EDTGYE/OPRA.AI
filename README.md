# OPRA AI (batch 1)

## Set up from an Android phone
1. supabase.com: create a project. SQL Editor: paste `supabase/migrations/001_core.sql`, then Run (once).
2. github.com: create an empty private repository with a README. Upload `opra-ai.zip` (Add file, Upload files).
3. On that repository: Code, Codespaces, Create codespace (desktop site helps). In its terminal run:
   `unzip -o opra-ai.zip && rm opra-ai.zip && git add -A && git commit -m "OPRA batch 1" && git push`
4. vercel.com: Add New, Project, import the repository. Add both variables from `.env.example`
   (Supabase: Project Settings, API). Use the publishable key, never the secret key. Deploy.
5. Supabase: Authentication, URL Configuration: set Site URL to your Vercel address.

## Phone test
Create account, name the business, add a customer and a product, place an order, check stock dropped.
Create a second account: it must see none of the first account's data.

## Troubleshooting
- NOT CONNECTED: variables missing; add them and redeploy.
- "relation does not exist" or "Could not find the function": run the SQL.
- Confirmation link opens the wrong site: fix the Site URL.

## Security checklist
- [x] Row Level Security and tenant-safe foreign keys  - [x] No secret keys in the app
- [ ] Rate limits, audit log, data export and deletion, error monitoring, backups

## Not built yet
AI agents, inbox, WhatsApp, email, voice, payments, workflows, analytics, team invites, billing,
testing center, demo mode, localization.

## Roadmap
2 AI provider adapter and agent runs. 3 workflows and test center. 4 WhatsApp and email.
5 payments, currencies, languages. 6 voice.   
 
