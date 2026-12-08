import zh from '../../public/_locales/zh_TW/messages.json';
import en from '../../public/_locales/en/messages.json';
import { builtInDef } from '@/core';
import { putCover } from '@/lib/thumbs';

const params = new URLSearchParams(globalThis.location?.search);
const english = params.get('lang') === 'en';
// ?many: every built-in topic, with real photos from picsum.photos.
const many = params.has('many');
const msgs = (english ? en : zh) as Record<string, { message: string }>;
const cats = english
  ? ['Friends', 'Marketing', 'Tech', 'Design', 'Photography', 'Lifestyle', 'Music']
  : ['好友', '行銷商業', '科技資訊', '藝術設計', '攝影剪輯', '生活休閒', '音樂影視'];
const names = ['angiewong_98', 'pb_design_lab', 'aiposthub', 'kevin_learn', 'plantica_jp', 'jessie.chu51', 'harryspeaks_', 'tenten.co', 'maxstudio.biz', 'growithfyn', 'olga.passione', 'joshuavermillion'];
const following = Array.from({ length: 48 }, (_, i) => ({
  id: String(i), username: names[i % names.length] + (i >= names.length ? i : ''), name: (english
    ? ['Angie Wong', 'Design Lab | AI × Design', 'AI Post', 'Kevin Learns Design', 'plantica', 'Jessie Chu']
    : ['Angie Wong', '設計實驗室｜AI × 設計', 'AI郵報', '凱文設計 Kevin', 'plantica', '朱德淮'])[i % 6],
  private: i % 3 === 0, mutual: i % 2 === 0, checked: 1, verified: false, pic: '', cat: i % 9 === 8 ? undefined : cats[i % cats.length],
}));
const topics = '行銷 設計 美食 旅遊 攝影 商業 科技 時尚 生活 音樂 藝術 寵物 運動 娛樂 美髮 彩妝 剪輯 理財 程式 心靈 語錄 動漫 戀愛 命理 網紅'.split(' ').filter(c => builtInDef(c, 'zh'));
const saved = Array.from({ length: many ? 240 : 24 }, (_, i) => ({
  id: 's' + i, code: 'C' + i, user: names[i % names.length], type: (['image', 'video', 'carousel'] as const)[i % 3], takenAt: 0, pic: '',
  caption: (english
    ? ['Comment "LEARN" and I will send you the full guide. Save this for the next time you get stuck.', 'Seven prompts that make your assistant think like a founder: market, leverage, traffic, systems.', 'Sales = pain point + solution. Three real examples, broken down.']
    : ['留言「LEARN」，我把整份資源發給你。看完先存起來，下次卡關時會用到。', '這七個指令讓 Claude 進入創辦人模式：從市場、槓桿、流量、系統等方向思考。', '銷售 = 痛點情境 + 解決方案。三個真實案例拆解。'])[i % 3],
  alt: '', cat: many ? topics[Math.floor(topics.length * ((i * 0.618) % 1) ** 1.6)] : cats[(i % 4) + 1],
  ...(i % 7 === 6 ? { thumb: '' } : { thumb: 'mock', w: 1080, h: [1350, 1080, 1920, 1440][i % 4] }),
}));
function sampleCover(i: number, h: number) {
  const a = (i * 53) % 360, b = (a + 70) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="oklch(0.62 0.14 ${a})"/><stop offset="1" stop-color="oklch(0.4 0.12 ${b})"/></linearGradient></defs><rect width="1080" height="${h}" fill="url(#g)"/></svg>`;
  return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml' } });
}
const summaries = english ? {
  Marketing: [{ id: 'd1', text: '• Key | Sales formula: pain point + solution. Describe the reader\'s situation first, then give steps they can follow [1][3]\n• How | Opening hook:\n   ◦ Keep strangers in the first 3 seconds with a contrast line, such as "It took me three years to see this" [2]\n   ◦ Put only one sentence on the first slide, big enough to read on a phone [3]\n• Try | Today: rewrite the first line of your latest video as a contrast line and compare 3-second retention [2]\n• Note | Comment-for-resource: send the reply by DM so it is not marked as spam [4]', sourceIds: ['s1', 's5', 's9', 's13'], notes: ['Turn into one formula'], at: Date.now() }, { id: 'd2', title: 'Edited note', sourceIds: ['s1', 's5', 's9', 's13'], at: Date.now(), text: 'Situation first, then the method', edited: {
    thesis: 'Content sells when the first 3 seconds name the reader\'s situation.',
    chapters: [
      { claim: 'Name the pain first, or nobody hears the method', points: [{ text: 'The sales formula is pain point plus solution', sources: [1, 3, 4], kind: 'principle' as const }, { text: 'All three real examples describe the situation before the steps', sources: [3], kind: 'case' as const }] },
      { claim: 'The opening has one job: keep strangers watching', points: [{ text: 'Three-step opening', sources: [2], kind: 'principle' as const, steps: ['Say the reader\'s situation', 'Add one contrast line', 'Promise what they get at the end'] }, { text: 'One sentence on the first slide', sources: [3], kind: 'principle' as const }] },
    ],
    tensions: [{ a: { text: 'Give the answer right away', sources: [1] }, b: { text: 'Build curiosity, then give the answer', sources: [2] } }],
    actions: ['Rewrite the first line of your latest video as a contrast line'],
    resources: [{ text: 'Free marketing live stream, 2026/5/30', sources: [4] }],
    thin: 2,
  } }],
} : {
  行銷商業: [{ id: 'd1', text: '• 重點｜銷售公式：痛點情境 + 解決方案，先描述讀者的處境，再給可以照做的方法 [1][3]\n• 做法｜開場鉤子：\n   ◦ 前 3 秒用反差句留住陌生人，例如「我花了三年才發現」[2]\n   ◦ 字卡第一張只放一句話，字級要大到手機上不用放大 [3]\n• 照做｜今天就試：把最近一支影片的開頭改成反差句，比較 3 秒留存 [2]\n• 留意｜留言換資源：回覆要用私訊送出，避免被當成垃圾留言 [4]', sourceIds: ['s1', 's5', 's9', 's13'], notes: ['濃縮成公式'], at: Date.now() }, { id: 'd2', title: '編輯筆記', sourceIds: ['s1', 's5', 's9', 's13'], at: Date.now(), text: '先講處境，再給方法', edited: {
    thesis: '內容能不能賣，要看前 3 秒有沒有說中讀者的處境。',
    chapters: [
      { claim: '先說中痛點，方法才有人聽', points: [{ text: '銷售公式是痛點情境加解決方案', sources: [1, 3, 4], kind: 'principle' as const }, { text: '三個真實案例都先寫處境再給做法', sources: [3], kind: 'case' as const }] },
      { claim: '開場只做一件事：留住陌生人', points: [{ text: '開場三步', sources: [2], kind: 'principle' as const, steps: ['說出讀者的處境', '丟一句反差', '承諾看完能得到什麼'] }, { text: '字卡第一張只放一句話', sources: [3], kind: 'principle' as const }] },
    ],
    tensions: [{ a: { text: '開頭要立刻給答案', sources: [1] }, b: { text: '先製造懸念再給答案', sources: [2] } }],
    actions: ['把最近一支影片的第一句改成反差句'],
    resources: [{ text: '行銷免費直播，2026/5/30', sources: [4] }],
    thin: 2,
  } }],
};
const [list, note] = Object.values(summaries)[0];
const manySummaries = { 行銷: [note, list], 設計: [note], 旅遊: [list], 美食: [note] };
const avatars = Object.fromEntries([...names].map((n, i) => [n, `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="oklch(0.72 0.12 ${(i * 47) % 360})"/><text x="20" y="26" font-size="16" text-anchor="middle" fill="white" font-family="sans-serif">${n[0].toUpperCase()}</text></svg>`)}`]));
let store: Record<string, unknown> = {
  following, saved, summaries: many ? manySummaries : summaries, avatars,
  settings: { apiKey: 'dev', lang: english ? 'en' : 'zh' },
  lastSync: { saved: Date.now() - 36e5, following: Date.now() - 864e5 },
};

Object.assign(globalThis, {
  chrome: {
    i18n: {
      getMessage: (k: string, a: string[] = []) => (msgs[k]?.message || '').replace(/\$(\d)/g, (_, i) => a[i - 1] ?? ''),
      getUILanguage: () => (english ? 'en' : 'zh-TW'),
    },
    storage: {
      local: {
        get: async () => structuredClone(store),
        set: async (v: Record<string, unknown>) => { store = { ...store, ...structuredClone(v) }; },
        clear: async () => { store = {}; },
        remove: async (keys: string[]) => { for (const k of keys) delete store[k]; },
      },
    },
  },
});

const photo = (i: number, h: number) => fetch(`https://picsum.photos/seed/${i}/480/${Math.round(h * 4 / 9)}`).catch(() => sampleCover(i, h));
if (globalThis.caches) await Promise.all(saved.map(async (p, i) => { if ('h' in p) await putCover(p.id, many ? await photo(i, p.h!) : sampleCover(i, p.h!)); }));
