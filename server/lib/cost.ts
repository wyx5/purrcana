import { db, today } from '../db/client';
import { LOCAL_USER_ID } from './user';

export function priceIn(): number {
  return Number(process.env.PRICE_IN_PER_M ?? 2);
}

export function priceOut(): number {
  return Number(process.env.PRICE_OUT_PER_M ?? 8);
}

export function budgetLimit(): number {
  return Number(process.env.DAILY_BUDGET_CNY ?? 2);
}

/** 单价按百万 token 计，返回人民币 */
export function calcCost(tokensIn: number, tokensOut: number): number {
  return (tokensIn / 1e6) * priceIn() + (tokensOut / 1e6) * priceOut();
}

export interface UsageToday {
  day: string;
  calls: number;
  costCny: number;
  limitCny: number;
  remainingCny: number;
  exceeded: boolean;
}

/** 额度按用户隔离：多人共用一份额度会让一个人把另一个人的用量吃掉 */
export function getUsageToday(userId: string = LOCAL_USER_ID): UsageToday {
  const day = today();
  const row = db
    .prepare('SELECT calls, cost_cny FROM daily_usage WHERE user_id = ? AND day = ?')
    .get(userId, day) as { calls: number; cost_cny: number } | undefined;

  const calls = row?.calls ?? 0;
  const costCny = row?.cost_cny ?? 0;
  const limitCny = budgetLimit();

  return {
    day,
    calls,
    costCny: Number(costCny.toFixed(6)),
    limitCny,
    remainingCny: Number(Math.max(0, limitCny - costCny).toFixed(6)),
    exceeded: costCny >= limitCny,
  };
}

export function recordUsage(costCny: number, userId: string = LOCAL_USER_ID): void {
  const day = today();
  db.prepare(
    `INSERT INTO daily_usage (user_id, day, calls, cost_cny) VALUES (?, ?, 1, ?)
     ON CONFLICT(user_id, day) DO UPDATE SET calls = calls + 1, cost_cny = cost_cny + excluded.cost_cny`,
  ).run(userId, day, costCny);
}
