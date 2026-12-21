export type MilestoneMetric = "surveys" | "tasks" | "invites";

export interface MilestoneQuestDef {
  key: string;
  title: string;
  description: string;
  rewardPoints: number;
  target: number;
  metric: MilestoneMetric;
}

export const MILESTONE_QUESTS: MilestoneQuestDef[] = [
  {
    key: "ms_survey_1",
    title: "Анхны судалгаа",
    description: "1 судалгаа амжилттай бөглөх",
    rewardPoints: 200,
    target: 1,
    metric: "surveys",
  },
  {
    key: "ms_survey_3",
    title: "Тууштай судлаач",
    description: "Нийт 3 судалгаа бөглөх",
    rewardPoints: 500,
    target: 3,
    metric: "surveys",
  },
  {
    key: "ms_task_2",
    title: "Даалгавар гүйцэтгэгч",
    description: "2 даалгавар эсвэл Offerwall биелүүлэх",
    rewardPoints: 400,
    target: 2,
    metric: "tasks",
  },
  {
    key: "ms_invite_1",
    title: "Анхны урилга",
    description: "Урилгын линкээр 1 найз урих",
    rewardPoints: 300,
    target: 1,
    metric: "invites",
  },
  {
    key: "ms_invite_5",
    title: "4% Урилгын шат",
    description: "Нийт 5 найз урих",
    rewardPoints: 1000,
    target: 5,
    metric: "invites",
  },
];
