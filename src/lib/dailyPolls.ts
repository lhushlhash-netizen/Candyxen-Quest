export const DAILY_POLL_REWARD_POINTS = 50;

export interface DailyPollOption {
  id: string;
  label: string;
  baseVotes: number;
}

export interface DailyPollItem {
  id: string;
  topic: string;
  question: string;
  options: DailyPollOption[];
}

export const DAILY_POLL_POOL: DailyPollItem[] = [
  {
    id: "poll-reward-pref",
    topic: "Шагнал",
    question: "Та цуглуулсан оноогоо ихэвчлэн ямар шагнал болгон татдаг вэ?",
    options: [
      { id: "opt-roblox", label: "Roblox Robux (Plus Send)", baseVotes: 64 },
      { id: "opt-mlbb", label: "Mobile Legends DIAMOND", baseVotes: 51 },
      { id: "opt-pubg", label: "PUBG Mobile UC", baseVotes: 38 },
      { id: "opt-cash", label: "Банкны данс", baseVotes: 42 },
    ],
  },
  {
    id: "poll-best-time",
    topic: "Хэвшил",
    question: "Та өдрийн аль цагт судалгаа болон даалгавраа хийхэд илүү тухтай байдаг вэ?",
    options: [
      { id: "opt-morning", label: "Өглөө (08:00–12:00)", baseVotes: 24 },
      { id: "opt-afternoon", label: "Өдөр (12:00–18:00)", baseVotes: 46 },
      { id: "opt-evening", label: "Орой (18:00–22:00)", baseVotes: 79 },
      { id: "opt-night", label: "Шөнө (22:00 хойш)", baseVotes: 35 },
    ],
  },
  {
    id: "poll-task-type",
    topic: "Даалгавар",
    question: "Танд ямар төрлийн даалгавар биелүүлэхэд хамгийн хялбар санагддаг вэ?",
    options: [
      { id: "opt-survey", label: "Богино судалгаа бөглөх", baseVotes: 68 },
      { id: "opt-quiz", label: "Танин мэдэхүйн сорил", baseVotes: 44 },
      { id: "opt-social", label: "Сошиал дагах / лайк даалгавар", baseVotes: 53 },
      { id: "opt-daily", label: "Өдрийн ирц ба асуулга", baseVotes: 31 },
    ],
  },
  {
    id: "poll-device",
    topic: "Төхөөрөмж",
    question: "Та манай платформыг ихэвчлэн ямар төхөөрөмжөөс ашиглаж байна вэ?",
    options: [
      { id: "opt-android", label: "Android утас", baseVotes: 88 },
      { id: "opt-iphone", label: "iPhone (iOS)", baseVotes: 61 },
      { id: "opt-pc", label: "Компьютер / Зөөврийн PC", baseVotes: 39 },
      { id: "opt-both", label: "Утас болон PC ээлжилж", baseVotes: 22 },
    ],
  },
  {
    id: "poll-game-hours",
    topic: "Тоглоом",
    question: "Та долоо хоногт дунджаар хэдэн цаг онлайн тоглоом тоглодог вэ?",
    options: [
      { id: "opt-light", label: "3 цагаас бага", baseVotes: 29 },
      { id: "opt-mid", label: "3–7 цаг", baseVotes: 58 },
      { id: "opt-heavy", label: "8–15 цаг", baseVotes: 63 },
      { id: "opt-pro", label: "15+ цаг", baseVotes: 41 },
    ],
  },
  {
    id: "poll-ai-usage",
    topic: "Технологи",
    question: "Та хичээл болон өдөр тутмын ажилдаа AI туслах ашигладаг уу?",
    options: [
      { id: "opt-daily", label: "Өдөр бүр ашигладаг", baseVotes: 74 },
      { id: "opt-sometimes", label: "Хааяа шаардлагатай үед", baseVotes: 66 },
      { id: "opt-rare", label: "Бараг ашигладаггүй", baseVotes: 21 },
      { id: "opt-try", label: "Шинээр сурч эхэлж байгаа", baseVotes: 19 },
    ],
  },
  {
    id: "poll-new-reward",
    topic: "Санал",
    question: "Дараагийн шагналын жагсаалтад аль төрлийг нэмүүлэхийг хүсэж байна вэ?",
    options: [
      { id: "opt-valorant", label: "Valorant VP", baseVotes: 54 },
      { id: "opt-steam", label: "Steam Wallet код", baseVotes: 67 },
      { id: "opt-unitel", label: "Гар утасны нэгж / дата", baseVotes: 49 },
      { id: "opt-freefire", label: "Free Fire DIAMOND", baseVotes: 33 },
    ],
  },
  {
    id: "poll-discovery",
    topic: "Мэдээлэл",
    question: "Та CANDYXEN Quest-ийн талаар анх хаанаас мэдсэн бэ?",
    options: [
      { id: "opt-tiktok", label: "TikTok бичлэгээс", baseVotes: 82 },
      { id: "opt-friend", label: "Найзын урилгаар", baseVotes: 61 },
      { id: "opt-fb", label: "Facebook группээс", baseVotes: 43 },
      { id: "opt-discord", label: "Discord / Тоглоомын сувгаас", baseVotes: 28 },
    ],
  },
];

export function getDailyPollForDate(isoDate: string): DailyPollItem {
  if (!isoDate) return DAILY_POLL_POOL[0];
  let hash = 0;
  for (let i = 0; i < isoDate.length; i += 1) {
    hash = (hash * 31 + isoDate.charCodeAt(i)) >>> 0;
  }
  return DAILY_POLL_POOL[hash % DAILY_POLL_POOL.length];
}
