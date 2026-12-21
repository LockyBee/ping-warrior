import { MAX_PING_MS, SPIKE_MS } from './network'
import type { GameState, PlayerId, RankTier } from './types'

type Quip = readonly [en: string, zh: string]

// Pair the translations at the same index so switching languages preserves the joke.
export const rankLines = {
  '999ms PSYCHIC GOD': [
    ['You parried tomorrow’s attack yesterday.', '对手明天才出的招，你昨天就弹回去了。'],
    ['Your router is on Mars and you still read their soul.', '网线插在火星上，照样把对面看穿了。'],
    ['You didn’t react. You filed a parry permit in advance.', '这哪是反应，你这是提前一秒预约弹反。'],
    ['Physics called. It wants a rematch.', '光速都不够你用，你直接靠算命打架。'],
  ],
  'FIBER OPTIC MENACE': [
    ['Your ISP just filed a balance complaint.', '运营商连夜发邮件求你削弱自己。'],
    ['Are you sitting directly on top of the server rack?', '老实交代，你是不是把电脑直接插机房里了？'],
    ['Even packet loss stepped out of your way.', '连丢包见了你都得绕道走。'],
    ['That wasn’t a duel. That was a bandwidth audit.', '对面还在加载帧数，你已经在写结算感言了。'],
  ],
  'AIRPLANE WI-FI SURVIVOR': [
    ['You won on one bar and a bag of peanuts.', '一格信号配半包花生米，照样拿捏对面。'],
    ['Your character teleported enough for frequent-flyer miles.', '你这瞬移频率，航空公司都该给你发金卡。'],
    ['Slideshow FPS, championship mindset.', '别人打动作游戏，你用 PPT 打出冠军操作。'],
    ['Powered by willpower and 12% packet delivery.', '指令全靠随缘送达，全凭一身正气硬赢。'],
  ],
  'PACKET LOSS VICTIM': [
    ['Your comeback is still in transit.', '你的反杀指令正在快递中转站滞留。'],
    ['Your parry arrived three business days late.', '你的弹反预计三个工作日后送达战场。'],
    ['Half your inputs vanished in the Bermuda Triangle.', '你按的技能一半都发往百慕大三角了。'],
    ['Not a skill issue. Your packets went on strike.', '不是你菜，是你的数据包集体请年假了。'],
  ],
  'BLAME THE ROUTER': [
    ['Have you tried turning the duel off and on again?', '要不把这局拔掉电源，等十秒再重插试试？'],
    ['Someone in the building just opened a 4K stream.', '一定是隔壁有人偷偷开下载抢网速了。'],
    ['Your router blinked red and quietly judged you.', '路由器闪了两下红灯，并礼貌地放弃了治疗。'],
    ['Legally cleared to blame Wi-Fi for 24 hours.', '恭喜获得 24 小时合法甩锅给 Wi-Fi 许可证。'],
  ],
  'PRIORITY PACKET': [
    ['Your inputs skipped the queue.', '你的指令自带 VIP 通道，全程免排队。'],
    ['Clean reads, zero mercy, mild turbulence.', '网速虽有点颠，但你下手稳得像老司机。'],
    ['Lag tried to nerf you and gave up halfway.', '高延迟试图制裁你，结果半路被你反杀了。'],
    ['Delivered ahead of schedule with signature required.', '你的剑气准时签收，顺便给了对面一个差评。'],
  ],
  'LOCALHOST LEGEND': [
    ['Zero lag. Zero witnesses. Keep the receipt.', '零延迟无目击证人，建议截图留作呈堂证供。'],
    ['0ms ping — pure unfiltered hand diff.', '0ms 零借口局，纯靠手速把对面打服。'],
    ['Now try it again with 999ms on, coward.', '零延迟算什么本事，有种把 999ms 打开再战！'],
    ['Smooth as butter, ruthless as a ranked promo.', '丝滑得像德芙，下手狠得像晋级赛生死局。'],
  ],
  'SKILL ISSUE OFFLINE': [
    ['Zero ping. There goes the alibi.', '这局连网都没卡，借口也跟着掉线了。'],
    ['0ms detected. File your complaint locally.', '检测到 0ms 延迟，建议直接向自己的双手维权。'],
    ['The router has an airtight alibi this time.', '路由器拥有完美不在场证明，这锅甩不出去。'],
    ['Ping was innocent. Check the keyboard operator.', '网络完全无罪，建议排查键盘前 30 厘米故障。'],
  ],
  'DEADLOCK DETECTED': [
    ['Both clients insist they won.', '双方客户端都坚称自己赢了，服务器选择装死。'],
    ['Synchronized lag, synchronized tragedy.', '一样的卡顿，一样的结局，建议加赛一局定生死。'],
    ['The ref timed out trying to pick a winner.', '裁判算分算到 504 超时，干脆判你们握手言和。'],
    ['Two warriors entered. Zero packets settled it.', '打了整整 45 秒，胜负全被丢包吞干净了。'],
  ],
} as const satisfies Record<string, readonly [Quip, Quip, Quip, Quip]>

export function computeRank(s: GameState, id: PlayerId = 'p1'): RankTier {
  const f = s[id]
  if (s.winner === 'draw') return 'DEADLOCK DETECTED'
  if (s.winner !== id) {
    if (!s.maxPingMs) return 'SKILL ISSUE OFFLINE'
    return f.packetsLost ? 'PACKET LOSS VICTIM' : 'BLAME THE ROUTER'
  }
  if (f.maxPingParried === MAX_PING_MS) return '999ms PSYCHIC GOD'
  if (f.score >= 5000) return 'FIBER OPTIC MENACE'
  if (f.hp && s.peakPingMs >= SPIKE_MS) return 'AIRPLANE WI-FI SURVIVOR'
  return s.maxPingMs ? 'PRIORITY PACKET' : 'LOCALHOST LEGEND'
}
