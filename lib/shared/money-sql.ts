import { countedMovementSql, takesBackSql } from "@handijitcom/domain-treasury";

// The money of a period, one rule for every report (domain-treasury): what was taken back on a later
// day stands on its own day and comes off on the day it was taken back.

/** The money movements (`m`) with the line each takes back (`taken`), if it takes one back. */
const MONEY_FROM = `treasury_movement m
  LEFT JOIN treasury_movement taken ON taken.id = ${takesBackSql()}`;
/** What a movement is of: the line that takes an expense back is of the expenses. */
const MONEY_KIND = "COALESCE(taken.kind, m.kind)";
/** The movements a period counts: only a pair of the same day and account falls. */
const MONEY_COUNTS = `m.deleted_at IS NULL AND ${countedMovementSql()}`;

export { MONEY_COUNTS, MONEY_FROM, MONEY_KIND };
