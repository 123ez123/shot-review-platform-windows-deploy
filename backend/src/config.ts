import 'dotenv/config'
import path from 'path'

const cwd = process.cwd().replace(/\\/g, '/')
const defaultRoot = path.resolve(cwd, '..').replace(/\\/g, '/')

export const config = {
  port: Number(process.env.PORT ?? 3101),
  host: process.env.HOST ?? '0.0.0.0',
  projectsDir: (process.env.PROJECTS_DIR ?? path.join(defaultRoot, 'projects')).replace(/\\/g, '/'),
  assetsDir: (process.env.ASSETS_DIR ?? path.join(defaultRoot, 'assets')).replace(/\\/g, '/'),
  usersFile: (process.env.USERS_FILE ?? path.join(defaultRoot, 'users.json')).replace(/\\/g, '/'),
  uploadMaxBytes: Number(process.env.UPLOAD_MAX_BYTES ?? 20 * 1024 * 1024),
  authDevBypass: process.env.AUTH_DEV_BYPASS === 'true',
  llm: {
    baseUrl: process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1',
    apiKey: process.env.LLM_API_KEY ?? '',
    model: process.env.LLM_MODEL ?? 'gpt-4o-mini',
  },
}
