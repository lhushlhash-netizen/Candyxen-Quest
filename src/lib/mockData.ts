import type {
  AdvertiserOrder,
  CreatorAccessRequest,
  LeaderboardEntry,
  LedgerEntry,
  PayoutProof,
  PromoCodeItem,
  RedemptionRequest,
  SponsorBannerConfig,
  SupportTicket,
  TaskItem,
  TaskSubmission,
  UserProfile,
} from "./types";

export const INITIAL_USER: UserProfile = {
  id: "demo-user-01",
  username: "bat_erdene",
  displayName: "Бат-Эрдэнэ",
  email: "user@example.com",
  phone: "99118421",
  role: "user",
  pointsBalance: 17200,
  trustScore: 100,
  hiddenRankScore: 140,
  referralCode: "BAT8421",
  referredByCode: null,
  referralEarnedPoints: 700,
  lastCheckinDate: null,
  checkinStreak: 2,
  completedSurveysCount: 2,
  hideName: false,
  hidePoints: false,
  ageGroup: "18-24",
  occupation: "student_uni",
  location: "ulaanbaatar",
};

export const INITIAL_TASKS: TaskItem[] = [
  {
    id: "survey-youth-spending",
    title: "Залуусын дижитал хэрэглээ ба цахим төлбөрийн зан төлөв",
    description:
      "Ухаалаг утасны өдөр тутмын хэрэглээ, финтек апп болон цахим орчны аюулгүй байдлын талаарх 6 асуулттай судалгаа.",
    category: "survey",
    rewardPoints: 2500,
    estimatedMinutes: 3,
    quotaTotal: 100,
    quotaUsed: 26,
    targetAgeGroup: "all",
    targetOccupation: "all",
    instructions:
      "Асуулт бүрийг дор хаяж 4 секунд анхааралтай уншиж, бодит байдалд нийцүүлэн хариулна уу. Дунд нь анхаарал шалгах асуулт орсон.",
    isFeatured: true,
    platform: "all",
    createdAt: "2026-12-12T04:00:00Z",
    questions: [
      {
        id: "q1",
        prompt:
          "Та өдөрт дунджаар хэдэн цагийг гар утас, сошиал сүлжээ болон онлайн орчинд өнгөрөөдөг вэ?",
        type: "single",
        options: ["2 цагаас бага", "2–4 цаг", "5–6 цаг", "7 цагаас дээш"],
      },
      {
        id: "q2",
        prompt:
          "Та мэдээ, мэдээлэл авах болон чөлөөт цагаа өнгөрөөхдөө аль сувгийг хамгийн түлхүү ашигладаг вэ?",
        type: "single",
        options: ["Facebook", "TikTok", "Instagram", "YouTube"],
      },
      {
        id: "q3",
        prompt:
          "Өдөр тутмын худалдан авалт болон шилжүүлэгтээ та аль цахим төлбөрийн хэрэгслийг хамгийн их сонгодог вэ?",
        type: "single",
        options: ["Банкны апп / QPay", "ХасБанк апп", "SocialPay", "Toki"],
      },
      {
        id: "q4",
        prompt:
          "Анхаарал шалгах асуулт: Та судалгааг анхааралтай уншиж байгаагаа баталж 'Хөх' гэсэн хариултыг сонгоно уу.",
        type: "single",
        options: ["Улаан", "Хөх", "Ногоон", "Шар"],
        trapExpectedValue: "Хөх",
      },
      {
        id: "q5",
        prompt:
          "Та сошиал орчинд худал мэдээлэл эсвэл цахим дарамт, дээрэлхэлттэй хэр олон таарч байсан бэ?",
        type: "single",
        options: [
          "Огт таарч байгаагүй",
          "Хааяа анзаардаг",
          "Байнга шахуу таардаг",
          "Хувьдаа өртөж байсан",
        ],
      },
      {
        id: "q6",
        prompt:
          "Монголын дижитал үйлчилгээ, банк болон худалдааны апп-уудад ямар өөрчлөлт хийвэл танд илүү амар, найдвартай санагдах вэ?",
        type: "text",
      },
    ],
  },
  {
    id: "quiz-media-literacy",
    title: "Сошиал нөлөөлөл ба цахим худалдан авалтын хэв маяг",
    description:
      "Контент бүтээгчдийн зөвлөгөө, онлайн дэлгүүрийн итгэлцэл болон худалдан авалтын шийдвэрийн богино сорил.",
    category: "quiz",
    rewardPoints: 2100,
    estimatedMinutes: 3,
    quotaTotal: 80,
    quotaUsed: 19,
    targetAgeGroup: "all",
    targetOccupation: "all",
    instructions:
      "Нийт 4 асуултад бодитой хариулна уу. Анхаарал шалгах асуултад буруу хариулбал оноо олгогдохгүй.",
    platform: "all",
    createdAt: "2026-12-12T03:00:00Z",
    questions: [
      {
        id: "km1",
        prompt:
          "Сошиал медиа нөлөөлөгчдийн (Influencer) санал болгосон бүтээгдэхүүнийг та худалдан авах магадлал хэр өндөр вэ?",
        type: "single",
        options: [
          "Сэтгэгдэл, бодит туршлагыг нь шалгаж байж авдаг",
          "Шууд итгээд авдаг",
          "Бараг авдаггүй, зөвхөн сонирхдог",
          "Сурталчилгаа үзээд огт авдаггүй",
        ],
      },
      {
        id: "km2",
        prompt:
          "Хяналтын асуулт: Судалгааг нягталж уншиж байгаагаа баталж энд 'Тийм' гэсэн сонголтыг дарна уу.",
        type: "single",
        options: ["Үгүй", "Тийм", "Эргэлзэж байна"],
        trapExpectedValue: "Тийм",
      },
      {
        id: "km3",
        prompt:
          "Онлайн дэлгүүрээс бараа захиалахад таныг хамгийн их эргэлзүүлдэг зүйл юу вэ?",
        type: "single",
        options: [
          "Зурагнаасаа өөр чанаргүй бараа ирэх вий гэж",
          "Хүргэлтийн хугацаа удаашрах",
          "Урьдчилж мөнгө шилжүүлэхэд залилуулах вий гэж",
          "Хэмжээ, өнгө таарахгүй бол буцаахад төвөгтэй",
        ],
      },
      {
        id: "km4",
        prompt:
          "Та яагаад онлайн дэлгүүрээс захиалга хийхийг илүүд үздэг, эсвэл ямар нөхцөлд илүү итгэж худалдан авах вэ?",
        type: "text",
      },
    ],
  },
  {
    id: "survey-student-ai",
    title: "Оюутан, сурагчдын цахим сургалт ба хиймэл оюун (AI) хэрэглээ",
    description:
      "Хичээл давтах, бие даалт хийх болон дижитал ур чадвар эзэмшихэд хиймэл оюуны хэрэгслийг хэрхэн ашиглаж буй судалгаа.",
    category: "survey",
    rewardPoints: 2400,
    estimatedMinutes: 3,
    quotaTotal: 120,
    quotaUsed: 34,
    targetAgeGroup: "all",
    targetOccupation: "student_uni",
    instructions:
      "Өөрийн бодит туршлагад тулгуурлан хариулна уу. Хариултууд нь сургалтын хөтөлбөр сайжруулахад нэгтгэгдэж ашиглагдана.",
    isFeatured: true,
    platform: "all",
    createdAt: "2026-12-12T02:30:00Z",
    questions: [
      {
        id: "sa1",
        prompt:
          "Та хичээл, бие даалт эсвэл код бичих, хэл сурахдаа хиймэл оюуны (AI) хэрэгслийг хэр олон ашигладаг вэ?",
        type: "single",
        options: [
          "Өдөр бүр шахуу ашигладаг",
          "Долоо хоногт хэд хэдэн удаа",
          "Ховорхон, шаардлагатай үед л",
          "Одоогоор ашиглаж үзээгүй",
        ],
      },
      {
        id: "sa2",
        prompt:
          "Таны хувьд шинэ мэдлэг, ур чадвар бие даан сурахад аль хэлбэр нь хамгийн үр дүнтэй санагддаг вэ?",
        type: "single",
        options: [
          "Богино хэмжээний видео хичээл",
          "Дадлагын даалгавар ба төсөл дээр ажиллах",
          "Монгол хэлээрх цэгцтэй бичвэр гарын авлага",
          "Багш болон хамт олонтойгоо шууд хэлэлцэх",
        ],
      },
      {
        id: "sa3",
        prompt:
          "Анхаарал шалгах асуулт: Доорх тоонуудаас 'Гурав' гэсэн утгыг заавал сонгоно уу.",
        type: "single",
        options: ["Нэг", "Хоёр", "Гурав", "Дөрөв"],
        trapExpectedValue: "Гурав",
      },
      {
        id: "sa4",
        prompt:
          "Ирэх нэг жилийн хугацаанд та аль дижитал болон технологийн ур чадварыг (программчлал, дизайн, маркетинг г.м) хамгийн их сурахыг хүсэж байна вэ?",
        type: "text",
      },
    ],
  },
  {
    id: "social-tiktok-follow",
    title: "Монгол тоглоомын суваг дагаж сэтгэгдэл үлдээх",
    description:
      "TikTok сувгийг дагаад сүүлийн бичлэгийг нь дуустал үзэж утга бүхий сэтгэгдэл бичих даалгавар.",
    category: "social",
    rewardPoints: 1400,
    estimatedMinutes: 2,
    quotaTotal: 100,
    quotaUsed: 41,
    externalUrl: "https://www.tiktok.com",
    instructions:
      "1. Холбоосоор орж TikTok сувгийг дагана (Follow).\n2. Сүүлийн бичлэгийг үзэж зүрх (Like) дараад сэтгэгдэл бичнэ.\n3. Дагасан нь харагдах дэлгэцийн зураг болон өөрийн TikTok нэрээ илгээнэ үү.",
    requireScreenshot: true,
    verificationMode: "ai_proof",
    targetHandle: "@mongolgaming_mn",
    platform: "mobile",
    createdAt: "2026-12-12T02:00:00Z",
  },
  {
    id: "social-telegram-join",
    title: "Монгол урамшууллын Telegram сувагт нэгдэх",
    description:
      "Албан ёсны Telegram сувагт нэгдэж, Telegram ID-аараа 100% автоматаар баталгаажуулаад шууд 1,000 оноо авах.",
    category: "social",
    rewardPoints: 1000,
    estimatedMinutes: 1,
    quotaTotal: 200,
    quotaUsed: 45,
    externalUrl: "https://t.me/daalgavar_mn",
    instructions:
      "1. Холбоосоор орж Telegram сувагт Join дарж нэгдэнэ.\n2. Өөрийн Telegram тоон ID-г доор оруулаад 'Автоматаар шалгаж оноо авах' товчийг дарна уу.",
    requireScreenshot: false,
    verificationMode: "telegram",
    telegramChannel: "@daalgavar_mn",
    platform: "all",
    createdAt: "2026-12-12T01:30:00Z",
  },
  {
    id: "social-discord-join",
    title: "Монголын цахим спортын Discord серверт нэгдэх",
    description:
      "Discord бүлгэмд элсэж #welcome сувагт мэндчилгээ үлдээгээд 1,200 оноо авах.",
    category: "social",
    rewardPoints: 1200,
    estimatedMinutes: 1,
    quotaTotal: 150,
    quotaUsed: 68,
    externalUrl: "https://discord.com",
    instructions:
      "1. Discord серверт нэгдэнэ.\n2. Дүрмээ зөвшөөрч #welcome эсвэл #general сувагт мэндчилнэ.\n3. Өөрийн Discord хэрэглэгчийн нэрээ доор бичиж илгээнэ үү (серверээс гарвал оноо буцаагдана).",
    requireScreenshot: false,
    platform: "desktop",
    createdAt: "2026-12-12T01:00:00Z",
  },
];

export const INITIAL_SUBMISSIONS: TaskSubmission[] = [
  {
    id: "sub-demo-1",
    taskId: "social-tiktok-follow",
    taskTitle: "Монгол тоглоомын суваг дагаж сэтгэгдэл үлдээх",
    userId: "user-99",
    userName: "Тэмүүлэн",
    rewardPoints: 1400,
    proofText: "TikTok хаяг: @temuulen_gg — сувгийг дагаад сэтгэгдэл үлдээсэн.",
    status: "pending",
    createdAt: "2026-12-12T06:20:00Z",
  },
];

export const INITIAL_LEDGER: LedgerEntry[] = [
  {
    id: "led-ref-1",
    amount: 700,
    type: "referral_bonus",
    description: "Урилгын 5% урамшуулал (Найзын TimeWall даалгавар)",
    createdAt: "2026-12-12T03:10:00Z",
  },
  {
    id: "led-1",
    amount: 14000,
    type: "offerwall",
    description: "TimeWall — Микро даалгавар ($0.70)",
    createdAt: "2026-12-11T14:20:00Z",
  },
  {
    id: "led-2",
    amount: 2500,
    type: "survey",
    description: "Залуусын медиа хэрэглээний судалгаа #08",
    createdAt: "2026-12-11T10:05:00Z",
  },
];

export const INITIAL_REDEMPTIONS: RedemptionRequest[] = [
  {
    id: "red-demo-1",
    userId: "user-88",
    userName: "Энхжин",
    rewardKey: "robux_70_gp",
    rewardTitle: "Roblox · 70 Robux",
    pointsCost: 28000,
    destination: "@candyxen_player",
    status: "pending",
    createdAt: "2026-12-12T05:45:00Z",
  },
  {
    id: "red-demo-2",
    userId: "user-91",
    userName: "Тэмүүлэн",
    rewardKey: "cash_5000",
    rewardTitle: "Бэлэн мөнгө · 5,000 ₮",
    pointsCost: 50000,
    destination: "Хаан Банк · MN170005005012345678 · Тэмүүлэн",
    status: "pending",
    createdAt: "2026-12-12T06:15:00Z",
  },
];

export const INITIAL_PROOFS: PayoutProof[] = [
  {
    id: "p1",
    maskedUser: "А***",
    rewardTitle: "MLBB · 55 DIAMOND",
    pointsCost: 32000,
    dateLabel: "Өнөөдөр 14:15",
  },
  {
    id: "p2",
    maskedUser: "М***",
    rewardTitle: "Roblox · 100 Robux (Plus Send)",
    pointsCost: 40000,
    dateLabel: "Өнөөдөр 12:40",
  },
  {
    id: "p3",
    maskedUser: "Т***",
    rewardTitle: "Бэлэн мөнгө · 5,000 ₮ (Хаан Банк)",
    pointsCost: 50000,
    dateLabel: "Өчигдөр 21:10",
  },
  {
    id: "p4",
    maskedUser: "С***",
    rewardTitle: "Roblox · 70 Robux (Plus Send)",
    pointsCost: 28000,
    dateLabel: "Өчигдөр 20:35",
  },
];

export const INITIAL_PROMO_CODES: PromoCodeItem[] = [
  {
    id: "promo-welcome-500",
    code: "WELCOME500",
    points: 500,
    maxUses: 100,
    usedCount: 12,
    redeemedByUserIds: [],
    isActive: true,
  },
];

export const INITIAL_SPONSOR_BANNER: SponsorBannerConfig = {
  enabled: true,
  badge: "Спонсор",
  title:
    "Та судалгаа болон брэндээ бодит Монгол хэрэглэгчдэд хүргэхийг хүсэж байна уу?",
  ctaLabel: "Захиалга өгөх",
  targetUrl: "/advertise",
};

export const INITIAL_ADVERTISER_ORDERS: AdvertiserOrder[] = [
  {
    id: "adv-demo-1",
    packageType: "survey",
    orgName: "МУИС · Дипломын судалгаа",
    contact: "9911xxxx / Telegram @student_mn",
    participantsCount: 100,
    questionsCount: 8,
    estimatedPriceMnt: 45000,
    notes: "Оюутнуудын цахим төлбөрийн хэрэглээний судалгаа 24 цагт авъя.",
    status: "new",
    createdAt: "2026-12-12T06:00:00Z",
  },
];

export const INITIAL_CREATOR_REQUESTS: CreatorAccessRequest[] = [];

export const INITIAL_SUPPORT_TICKETS: SupportTicket[] = [];

export const INITIAL_LEADERBOARD_PEERS: LeaderboardEntry[] = [
  { id: "lb-1", displayName: "Т***", pointsBalance: 72400, surveysCount: 16, hiddenRankScore: 1850 },
  { id: "lb-2", displayName: "Энх-Амгалан", pointsBalance: 64500, surveysCount: 14, hiddenRankScore: 1620 },
  { id: "lb-3", displayName: "М***", pointsBalance: 51200, surveysCount: 11, hiddenRankScore: 1240 },
  { id: "lb-4", displayName: "Анужин", pointsBalance: 44800, surveysCount: 9, hiddenRankScore: 1080 },
  { id: "lb-5", displayName: "Хүслэн", pointsBalance: 38900, surveysCount: 8, hiddenRankScore: 840 },
  { id: "lb-6", displayName: "С***", pointsBalance: 33500, surveysCount: 7, hiddenRankScore: 710 },
  { id: "lb-7", displayName: "Номин", pointsBalance: 29400, surveysCount: 6, hiddenRankScore: 630 },
  { id: "lb-8", displayName: "Төгөлдөр", pointsBalance: 26700, surveysCount: 6, hiddenRankScore: 490 },
  { id: "lb-9", displayName: "О***", pointsBalance: 23800, surveysCount: 5, hiddenRankScore: 410 },
  { id: "lb-10", displayName: "Цэлмэг", pointsBalance: 21300, surveysCount: 5, hiddenRankScore: 340 },
  { id: "lb-11", displayName: "Ганзориг", pointsBalance: 19600, surveysCount: 4, hiddenRankScore: 260 },
  { id: "lb-12", displayName: "Уянга", pointsBalance: 18400, surveysCount: 3, hiddenRankScore: 210 },
  { id: "lb-13", displayName: "Дөлгөөн", pointsBalance: 14900, surveysCount: 3, hiddenRankScore: 125 },
  { id: "lb-14", displayName: "Э***", pointsBalance: 12300, surveysCount: 2, hiddenRankScore: 90 },
  { id: "lb-15", displayName: "Билгүүн", pointsBalance: 9800, surveysCount: 2, hiddenRankScore: 60 },
  { id: "lb-16", displayName: "Мишээл", pointsBalance: 6400, surveysCount: 1, hiddenRankScore: 30 },
];
