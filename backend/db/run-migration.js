import pg from 'pg';
const { Client } = pg;

if (!process.env.DATABASE_URL) {
    console.error('❌ DATABASE_URL environment variable is required.');
    process.exit(1);
}

const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false'
    }
});

async function runMigration() {
    try {
        await client.connect();
        console.log('Connected to database');

        // Add data column
        await client.query(`
            ALTER TABLE events 
            ADD COLUMN IF NOT EXISTS data JSONB DEFAULT '{}'::jsonb
        `);
        console.log('✓ Added data column');

        // Update existing rows
        const result2 = await client.query(`
            UPDATE events 
            SET data = '{}'::jsonb 
            WHERE data IS NULL
        `);
        console.log(`✓ Updated ${result2.rowCount} existing events`);

        console.log('\n✅ Migration completed successfully!');
    } catch (error) {
        console.error('❌ Migration failed:', error.message);
        process.exit(1);
    } finally {
        await client.end();
    }
}

runMigration();
