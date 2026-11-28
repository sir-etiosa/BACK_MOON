import { prisma } from "../../db/prisma.js";

export interface UserCreditAddress {
  chain: string;
  address: string;
}

export interface UserCreditBalance {
  symbol: string;
  chain: string;
  decimals: number;
  balanceMinor: string;
}

export interface UserCreditRow {
  userId: string;
  email: string;
  createdAt: string;
  addresses: UserCreditAddress[];
  credits: UserCreditBalance[];
}

/**
 * One row per real user (the system/house account is excluded — it isn't a customer),
 * joining their deposit addresses with their non-zero ledger balances. Two flat
 * queries + an in-memory merge, not an N+1 per user — same shape as
 * treasury.service.ts's exposure report.
 */
export async function getUserCreditsReport(): Promise<UserCreditRow[]> {
  const users = await prisma.user.findMany({
    where: { status: { not: "system" } },
    select: { id: true, email: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });

  const [addressRows, balanceRows] = await Promise.all([
    prisma.userAddress.findMany({ select: { userId: true, chain: true, address: true } }),
    prisma.$queryRaw<{ userId: string; symbol: string; chain: string; decimals: number; balance: string }[]>`
      SELECT a.user_id AS "userId", ast.symbol, ast.chain, ast.decimals, b.balance::text AS balance
      FROM ledger_account_balances b
      JOIN ledger_accounts a ON a.id = b.ledger_account_id
      JOIN assets ast ON ast.id = a.asset_id
      WHERE a.type = 'USER_ASSET' AND a.user_id IS NOT NULL AND b.balance <> 0
    `,
  ]);

  const addressesByUser = new Map<string, UserCreditAddress[]>();
  for (const row of addressRows) {
    const list = addressesByUser.get(row.userId) ?? [];
    list.push({ chain: row.chain, address: row.address });
    addressesByUser.set(row.userId, list);
  }

  const creditsByUser = new Map<string, UserCreditBalance[]>();
  for (const row of balanceRows) {
    const list = creditsByUser.get(row.userId) ?? [];
    list.push({ symbol: row.symbol, chain: row.chain, decimals: row.decimals, balanceMinor: row.balance });
    creditsByUser.set(row.userId, list);
  }

  return users.map((u) => ({
    userId: u.id,
    email: u.email,
    createdAt: u.createdAt.toISOString(),
    addresses: addressesByUser.get(u.id) ?? [],
    credits: creditsByUser.get(u.id) ?? [],
  }));
}
