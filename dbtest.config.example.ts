import type { DBTestConfig } from './src/types.js'

const config: DBTestConfig = {
  provider: 'postgres',
  connectionString: 'postgresql://postgres:postgres@localhost:5432/testdb',

  skills: [
    'fk-violations',
    'fk-cycles',
    'index-coverage',
    'nullable-audit',
    'schema-integrity',
    'custom-assertions',
    'duplicate-detection',
    'type-format-validators',
    'distribution-drift',
    'cardinality-regressions',
    'table-statistics',
    'slow-query-candidates',
  ],

  baselines: {
    schema: './baselines/schema.json',
    distribution: './baselines/dist.json',
    cardinality: './baselines/card.json',
  },

  assertions: [
    {
      name: 'Users table not empty',
      query: 'SELECT COUNT(*) as count FROM users',
      expect: { count: { $gt: 0 } },
    },
    {
      name: 'No orphaned orders',
      query: `SELECT COUNT(*) as count FROM orders o LEFT JOIN users u ON o.user_id = u.id WHERE u.id IS NULL`,
      expect: { count: 0 },
    },
    {
      name: 'All emails are unique',
      query: `SELECT email, COUNT(*) as cnt FROM users GROUP BY email HAVING COUNT(*) > 1`,
      expect: { rowCount: 0 },
    },
  ],

  output: {
    format: 'both',
    dir: './reports',
  },
}

export default config

// --- SQL Server example ---
// const mssqlConfig: DBTestConfig = {
//   provider: 'mssql',
//   connectionString: 'sqlserver://sa:YourPassword@localhost:1433/testdb',
//   skills: [
//     'fk-violations',
//     'fk-cycles',
//     'index-coverage',
//     'nullable-audit',
//     'schema-integrity',
//     'custom-assertions',
//     'duplicate-detection',
//     'type-format-validators',
//     'distribution-drift',
//     'cardinality-regressions',
//     'table-statistics',
//     'slow-query-candidates',
//   ],
//   baselines: {
//     schema: './baselines/schema.json',
//     distribution: './baselines/dist.json',
//     cardinality: './baselines/card.json',
//   },
//   assertions: [
//     {
//       name: 'Users table has data',
//       query: 'SELECT COUNT(*) AS count FROM users',
//       expect: { count: { $gt: 0 } },
//     },
//   ],
//   output: {
//     format: 'both',
//     dir: './reports',
//   },
// }
