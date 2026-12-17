import { spawnSync } from 'node:child_process'
import { createHash, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto'

// The Keychain item is useless without the random key in this browser origin.
export function vault(key, addr) {
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) throw Error('expired')
  const secret = Buffer.from(key, 'hex')
  const account = createHash('sha256').update(addr).update(secret).digest('hex')
  const args = ['-s', 'fun.yunle.home.preview.ha', '-a', account]
  const run = (params, input) => spawnSync('/usr/bin/security', params, { input, encoding: 'utf8', timeout: 5000 })
  function read() {
    const r = run(['find-generic-password', ...args, '-w'])
    if (r.status === 44) return null
    if (r.status !== 0) throw Error('keychain')
    const b = Buffer.from(r.stdout.trim(), 'base64')
    const c = createDecipheriv('aes-256-gcm', secret, b.subarray(0, 12))
    c.setAuthTag(b.subarray(12, 28))
    return Buffer.concat([c.update(b.subarray(28)), c.final()]).toString()
  }
  function remove() {
    const r = run(['delete-generic-password', ...args])
    if (![0, 44].includes(r.status)) throw Error('keychain')
  }
  function save(token) {
    const iv = randomBytes(12),
      c = createCipheriv('aes-256-gcm', secret, iv)
    const body = Buffer.concat([c.update(token, 'utf8'), c.final()])
    const value = Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')
    run(['-i'], ['add-generic-password', '-U', ...args, '-X', Buffer.from(value).toString('hex')].join(' ') + '\n')
    if (read() !== token) throw Error('keychain')
  }
  return { read, save, remove }
}
