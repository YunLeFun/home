import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
const base = join(homedir(), '.local/share/yun-home/home-assistant')
const registry = (kind) => JSON.parse(readFileSync(join(base, '.storage/core.' + kind + '_registry'), 'utf8')).data
export async function snapshot() {
  const ping = await fetch('http://127.0.0.1:8123/api/', { redirect: 'error', signal: AbortSignal.timeout(1800) })
  if (![200, 401].includes(ping.status)) throw Error('offline')
  await ping.body?.cancel()
  const dev = registry('device').devices,
    entities = registry('entity').entities
  const db = new DatabaseSync(join(base, 'home-assistant_v2.db'), { readOnly: true })
  try {
    const run = db
      .prepare('select unixepoch(start) as epoch from recorder_runs where end is null order by run_id desc limit 1')
      .get()
    if (!run) throw Error('no active recorder')
    const last =
      db.prepare(`select s.state,s.last_updated_ts as ts,json_extract(a.shared_attrs,'$.current_position') as pos,json_extract(a.shared_attrs,'$.current_temperature') as temp,json_extract(a.shared_attrs,'$.temperature') as target,json_extract(a.shared_attrs,'$.unit_of_measurement') as unit
 ,json_extract(a.shared_attrs,'$.brightness') as brightness,json_extract(a.shared_attrs,'$.color_temp_kelvin') as kelvin
 from states s left join state_attributes a using(attributes_id)
 where s.metadata_id=(select metadata_id from states_meta where entity_id=?) order by state_id desc limit 1`)
    function read(model, domain, label) {
      const ids = dev.filter((d) => d.model === model).map((d) => d.id)
      const match = entities.filter(
        (e) =>
          ids.includes(e.device_id) &&
          !e.disabled_by &&
          e.entity_id.startsWith(domain + '.') &&
          (!label || (label === '整组' ? e.original_name?.trim() === '窗帘' : e.original_name?.trim().endsWith(label))),
      )
      if (match.length !== 1) return { state: 'unbound' }
      const row = last.get(match[0].entity_id)
      if (!row || row.ts < run.epoch) return { state: 'unknown' }
      return row
    }
    const washer = 'mibx5.washer.f56'
    return {
      at: Date.now(),
      items: {
        'night-light': read('yeelink.light.lamp1', 'light', '灯'),
        washer: read(washer, 'sensor', ' 工作状态'),
        remaining: read(washer, 'sensor', ' 剩余时间'),
        remote: read(washer, 'binary_sensor', '洗衣机上桶 安全远程控制状态'),
        washerPower: read(washer, 'switch', '洗衣机上桶 开关'),
        washerMode: read(washer, 'select', '洗衣机上桶 模式'),
        washerSoak: read(washer, 'number', '洗衣机上桶 浸泡时长'),
        washerDryLevel: read(washer, 'select', '洗衣机上桶 烘干级别'),
        washerDryDegree: read(washer, 'select', '洗衣机上桶 烘干程度'),
        washerDoor: read(washer, 'sensor', '洗衣机上桶 门状态'),
        curtain: read('xiaomi.curtain.003', 'cover', '整组'),
        left: read('xiaomi.curtain.003', 'cover', '左窗帘'),
        right: read('xiaomi.curtain.003', 'cover', '右窗帘'),
        'air-conditioner': read('xiaomi.airc.f53h00', 'climate'),
        main: read('xiaomi.airc.h40h00', 'climate'),
        second: read('xiaomi.airc.h50h00', 'climate'),
        'robot-vacuum': read('xiaomi.vacuum.c107', 'vacuum'),
        television: read('xiaomi.tv.mih1', 'media_player'),
        fan: read('dmaker.fan.p23', 'fan'),
      },
    }
  } finally {
    db.close()
  }
}
