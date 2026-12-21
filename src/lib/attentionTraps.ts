import type { SurveyQuestion } from "@/lib/types";

interface TrapTemplate {
  prompt: string;
  options: [string, string, string, string];
  expected: string;
}

const ATTENTION_TRAP_POOL: readonly TrapTemplate[] = [
  {
    prompt: "Анхаарал шалгах: 3 + 4 хэдтэй тэнцүү вэ?",
    options: ["5", "6", "7", "8"],
    expected: "7",
  },
  {
    prompt: "Хяналтын асуулт: 9 − 5 хэд вэ?",
    options: ["2", "3", "4", "6"],
    expected: "4",
  },
  {
    prompt: "Анхаарал шалгах: 2 × 4 хэдтэй тэнцүү вэ?",
    options: ["6", "7", "8", "10"],
    expected: "8",
  },
  {
    prompt: "Долоо хоногт нийт хэдэн өдөр байдаг вэ?",
    options: ["5", "6", "7", "8"],
    expected: "7",
  },
  {
    prompt: "Даваа гарагийн дараах өдөр аль нь вэ?",
    options: ["Мягмар", "Лхагва", "Пүрэв", "Ням"],
    expected: "Мягмар",
  },
  {
    prompt: "Нэг жилд нийт хэдэн сар байдаг вэ?",
    options: ["10", "11", "12", "14"],
    expected: "12",
  },
  {
    prompt: "Дараах амьтдын аль нь нисэх чадвартай вэ?",
    options: ["Загас", "Шувуу", "Халим", "Яст мэлхий"],
    expected: "Шувуу",
  },
  {
    prompt: "Монгол улсын нийслэл хот аль нь вэ?",
    options: ["Эрдэнэт", "Дархан", "Улаанбаатар", "Чойбалсан"],
    expected: "Улаанбаатар",
  },
  {
    prompt: "Дараах тоонуудаас хамгийн ИХ тоог сонгоно уу.",
    options: ["14", "28", "9", "19"],
    expected: "28",
  },
  {
    prompt: "Дараах тоонуудаас хамгийн БАГА тоог сонгоно уу.",
    options: ["45", "18", "12", "33"],
    expected: "12",
  },
  {
    prompt: "Энэ өгүүлбэрийг уншсан бол «Баталгаажлаа» гэснийг сонгоно уу.",
    options: ["Алгасах", "Баталгаажлаа", "Дараа", "Мэдэхгүй"],
    expected: "Баталгаажлаа",
  },
  {
    prompt: "Зуны улирлын дараа аль улирал ирдэг вэ?",
    options: ["Хавар", "Өвөл", "Намар", "Зун"],
    expected: "Намар",
  },
  {
    prompt: "Дараах зүйлсээс аль нь жимс вэ?",
    options: ["Сандал", "Алим", "Цонх", "Үзэг"],
    expected: "Алим",
  },
  {
    prompt: "Танд өгөгдсөн заавраар «Дөрөв» гэсэн сонголтыг дарна уу.",
    options: ["Нэг", "Хоёр", "Гурав", "Дөрөв"],
    expected: "Дөрөв",
  },
];

function randomInt(max: number): number {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return arr[0] % max;
  }
  return Math.floor(Math.random() * max);
}

function stealthQuestionId(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    const bytes = new Uint8Array(4);
    globalThis.crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
      ""
    );
    return `q_${hex}`;
  }
  return `q_${Math.random().toString(36).slice(2, 10)}`;
}

export function createDynamicTrapQuestion(): SurveyQuestion {
  const tpl = ATTENTION_TRAP_POOL[randomInt(ATTENTION_TRAP_POOL.length)];
  const shuffled = [...tpl.options];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return {
    id: stealthQuestionId(),
    prompt: tpl.prompt,
    type: "single",
    options: shuffled,
    trapExpectedValue: tpl.expected,
  };
}
