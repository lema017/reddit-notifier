import { spawn } from 'node:child_process'

export function notify(title, message) {
  console.log(`\n🔔 ${title}\n${message}\n`)

  if (process.platform === 'darwin') {
    const safe = (s) =>
      String(s)
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\n/g, ' ')
    const script = `display notification "${safe(message).slice(0, 250)}" with title "${safe(title).slice(0, 120)}"`
    spawn('osascript', ['-e', script], { stdio: 'ignore', detached: true }).unref?.()
  }
}
