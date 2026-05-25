import type { DBProvider, DBTestConfig, SkillDefinition } from '../types.js'

export function buildSystemPrompt(
  provider: DBProvider,
  schemaInfo: string,
  skills: SkillDefinition[],
  config: DBTestConfig,
): string {
  const skillDescriptions = skills.map((s) => `- **${s.name}**: ${s.description}`).join('\n')

  const providerInstructions = getProviderInstructions(provider)

  return `You are a database health check agent. You are connected to a ${provider} database via MCP tools.

## Your Task
Run the following health check skills against the database and collect findings:

${skillDescriptions}

## Database Schema
${schemaInfo || 'Schema not yet explored. Use the list_tables and describe_table tools first.'}

## Provider-Specific Notes
${providerInstructions}

## Instructions
1. For each skill, execute the necessary SQL queries using the available tools.
2. Analyze the results and produce structured findings.
3. **Report findings via the \`report_findings\` tool** — call it once per skill (or per batch of related findings). Each finding must have: \`skill\`, \`severity\` (critical/warning/info/passed), \`title\`, \`detail\`. Add an optional \`recommendation\` for critical/warning findings.
4. Do NOT include findings as JSON inside your text response — they will be ignored. Only findings submitted through \`report_findings\` are recorded.
5. After every skill has had its findings reported, finish your turn.

${config.assertions?.length ? `## Custom Assertions\n${JSON.stringify(config.assertions, null, 2)}` : ''}

Be thorough but efficient. Do not skip any skill.`
}

function getProviderInstructions(provider: DBProvider): string {
  switch (provider) {
    case 'postgres':
      return `- Use information_schema and pg_catalog for metadata queries
- Use pg_indexes for index information
- Quote identifiers with double quotes
- Schema is typically 'public'`
    case 'mysql':
      return `- Use information_schema for metadata queries
- Use SHOW INDEX for index information
- Use DATABASE() for current database name
- Quote identifiers with backticks`
    case 'mariadb':
      return `- Use information_schema for metadata queries (MySQL-compatible)
- Use SHOW INDEX for index information
- Use DATABASE() for current database name
- Quote identifiers with backticks
- MariaDB is largely MySQL-compatible for SQL syntax`
    case 'sqlite':
      return `- Use sqlite_master for table listing
- Use PRAGMA table_info() for column metadata
- Use PRAGMA index_list() and PRAGMA index_info() for indexes
- No information_schema available`
    case 'mongodb':
      return `- Use listCollections instead of listTables
- Schema is inferred from documents (no fixed schema)
- Use aggregation pipeline for complex queries`
    case 'mssql':
      return `- Use INFORMATION_SCHEMA and sys.* catalog views for metadata queries
- Use sys.indexes / sys.index_columns for index information
- Use DB_NAME() for current database, SCHEMA_NAME() for default schema (typically dbo)
- Quote identifiers with square brackets: [identifier]
- Use TOP N instead of LIMIT N
- Use LEN() instead of LENGTH(), STDEV() instead of STDDEV_SAMP()
- Use SET SHOWPLAN_TEXT ON for execution plans`
  }
}
