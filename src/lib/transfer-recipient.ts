import { prisma } from "./prisma";

export type TransferActor = { id: string; fullName: string };

export type RecipientMatch = {
  accountNumber: string;
  accountTitle: string;
  accountType: string;
  isOwn: boolean;
};

export type RecipientLookupResult = {
  matches: RecipientMatch[];
  error?: string;
  status?: number;
};

const NOT_FOUND = "No active DBS account was found for that account number or phone number.";

function normalizePhone(value: string) {
  const digits = value.replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

// Resolves a typed destination (account number like PKDBS12345678 or a phone number)
// to active same-bank CBS accounts and the real account holder name for verification.
export async function findTransferRecipients(queryRaw: string, actor: TransferActor): Promise<RecipientLookupResult> {
  const raw = queryRaw.trim();
  if (!raw) return { matches: [], error: "Enter a destination account number or phone number.", status: 400 };

  const upper = raw.toUpperCase().replace(/[\s-]/g, "");
  const digits = raw.replace(/\D/g, "");

  if (upper.startsWith("PKDBS")) {
    const acct = await prisma.cbsAccount.findFirst({ where: { accountNumber: upper } });
    if (!acct) return { matches: [], error: NOT_FOUND, status: 404 };
    const owner = acct.userId
      ? await prisma.user.findUnique({ where: { id: acct.userId }, select: { fullName: true, status: true } })
      : null;
    if (acct.status !== "ACTIVE" || (owner && owner.status !== "ACTIVE")) {
      return { matches: [], error: "This destination account is not active and cannot receive transfers.", status: 400 };
    }
    const isOwn = Boolean(acct.userId && acct.userId === actor.id);
    return {
      matches: [{
        accountNumber: acct.accountNumber,
        accountTitle: isOwn ? actor.fullName : owner?.fullName || "DBS Bank Account Holder",
        accountType: acct.accountType,
        isOwn,
      }],
    };
  }

  const phone = normalizePhone(raw);
  if (digits.length < 10) {
    return { matches: [], error: "Enter a full account number (e.g. PKDBS2000000001) or phone number (e.g. 03007654321).", status: 400 };
  }

  const users = await prisma.user.findMany({ where: { phone: { not: null } } });
  const owners = users.filter((u) => normalizePhone(u.phone || "") === phone);
  if (owners.length === 0) return { matches: [], error: NOT_FOUND, status: 404 };

  const ownerById = new Map(owners.map((u) => [u.id, u]));
  const accounts = await prisma.cbsAccount.findMany({
    where: { userId: { in: owners.map((u) => u.id) } },
    orderBy: { createdAt: "asc" },
  });
  const active = accounts.filter((a) => a.status === "ACTIVE" && a.userId && ownerById.get(a.userId)?.status === "ACTIVE");
  if (active.length === 0) {
    return { matches: [], error: "The account linked to this phone number is not active and cannot receive transfers.", status: 400 };
  }

  return {
    matches: active.map((a) => {
      const owner = a.userId ? ownerById.get(a.userId) : undefined;
      const isOwn = a.userId === actor.id;
      return {
        accountNumber: a.accountNumber,
        accountTitle: isOwn ? actor.fullName : owner?.fullName || "DBS Bank Account Holder",
        accountType: a.accountType,
        isOwn,
      };
    }),
  };
}

export async function resolveTransferRecipient(query: string, actor: TransferActor) {
  const result = await findTransferRecipients(query, actor);
  if (result.error) return result;
  if (result.matches.length > 1) {
    return {
      matches: [],
      error: "This phone number is linked to more than one account. Please enter the destination account number instead.",
      status: 400,
    };
  }
  return result;
}
