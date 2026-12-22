/**
 * The unpaid cheques and notes of a cari in lira, in SQL (`account`, `currency` its columns): a
 * paper closes the debt it was given for, not the risk, as it may still bounce. Only while its
 * credit stands in the ledger: a dishonoured one's debt is back in the balance already. The limit
 * of a cari kept in another currency is not compared with papers in lira.
 */
const unpaidPapers = (account: string, currency: string): string =>
  `CASE WHEN ${currency} <> 'TRY' THEN 0 ELSE COALESCE((SELECT SUM(paper.amount_base)
    FROM treasury_cheque paper WHERE paper.party_account_id = ${account}
      AND paper.direction = 'received' AND paper.entry_party_movement_id IS NOT NULL
      AND paper.status NOT IN ('collected', 'paid') AND paper.deleted_at IS NULL), 0) END`;

/**
 * Every live cari with a limit: what it owes, its unpaid papers and the two together, which is
 * what the limit is compared with, on its page, in the report, the list's filter and at a sale.
 */
const RISK_SQL = `SELECT held.*, held.balance + held.papers AS risk FROM (
    SELECT a.id AS account_id, a.contact_id, a.currency, a.credit_limit,
      COALESCE(b.debit - b.credit, 0) AS balance, ${unpaidPapers("a.id", "a.currency")} AS papers
    FROM party_account a LEFT JOIN party_balance b ON b.account_id = a.id
    WHERE a.deleted_at IS NULL AND a.credit_limit IS NOT NULL) held`;

/** Whether the cari of `account` (a column) is over its limit. */
const overLimit = (account: string): string =>
  `EXISTS (SELECT 1 FROM (${RISK_SQL}) limited
    WHERE limited.account_id = ${account} AND limited.risk > limited.credit_limit)`;

export { overLimit, RISK_SQL, unpaidPapers };
