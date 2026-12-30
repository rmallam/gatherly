import pkg from 'pg';
const { Pool } = pkg;
import fs from 'fs/promises';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Database connection pool
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

// Test connection and initialize schema
export async function initializeDatabase() {
    try {
        // Test connection
        const client = await pool.connect();
        console.log('✓ PostgreSQL connected successfully');

        // Check if tables exist (simple health check)
        try {
            await client.query('SELECT 1 FROM users LIMIT 1');
            console.log('✓ Database tables verified');

            // Auto-run OTP migration if needed (Quick fix for production)
            try {
                // Check if otp_codes exists
                await client.query('SELECT 1 FROM otp_codes LIMIT 1');
            } catch (err) {
                console.log('Creating otp_codes table...');
                const migrationPath = join(__dirname, '../migrations/08_create_otp_codes.sql');
                const migrationSql = await fs.readFile(migrationPath, 'utf8');
                await client.query(migrationSql);
                console.log('✓ Created otp_codes table');
            }

            // Auto-run Gift Registries migration if needed
            try {
                await client.query('SELECT 1 FROM gift_registries LIMIT 1');
            } catch (err) {
                console.log('Creating gift_registries table...');
                const migrationPath = join(__dirname, '../migrations/09_create_gifts_table.sql');
                const migrationSql = await fs.readFile(migrationPath, 'utf8');
                await client.query(migrationSql);
                console.log('✓ Created gift_registries table');
            }

            // Auto-run 005_add_expense_line_items migration if needed
            try {
                await client.query('SELECT split_type FROM event_expenses LIMIT 1');
            } catch (err) {
                console.log('Running 005_add_expense_line_items migration...');
                const migrationPath = join(__dirname, '../migrations/005_add_expense_line_items.sql');
                const migrationSql = await fs.readFile(migrationPath, 'utf8');
                await client.query(migrationSql);
                console.log('✓ Ran 005_add_expense_line_items migration');
            }

            // Auto-run passwordless auth OTP table if needed
            try {
                await client.query('SELECT 1 FROM auth_otp_codes LIMIT 1');
            } catch (err) {
                console.log('Creating auth_otp_codes table...');
                const migrationPath = join(__dirname, '../migrations/010_auth_otp_codes.sql');
                const migrationSql = await fs.readFile(migrationPath, 'utf8');
                await client.query(migrationSql);
                console.log('✓ Created auth_otp_codes table');
            }

            // Auto-run Magic Invites, prod-only columns & Guest Engagement migration (idempotent)
            try {
                await client.query(`
                    ALTER TABLE users  ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT false;
                    ALTER TABLE events ADD COLUMN IF NOT EXISTS cover_image_url TEXT;
                    ALTER TABLE guests ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
                    ALTER TABLE guests ADD COLUMN IF NOT EXISTS rsvp_status VARCHAR(20);
                    ALTER TABLE guests ADD COLUMN IF NOT EXISTS dietary_restrictions VARCHAR(255);
                    ALTER TABLE guests ADD COLUMN IF NOT EXISTS guest_note VARCHAR(280);
                    ALTER TABLE guests ADD COLUMN IF NOT EXISTS song_request VARCHAR(180);
                    ALTER TABLE guests ADD COLUMN IF NOT EXISTS bringing_item VARCHAR(180);
                    ALTER TABLE guests ADD COLUMN IF NOT EXISTS rsvp_updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
                    ALTER TABLE guests ADD COLUMN IF NOT EXISTS adults_count INTEGER;
                    ALTER TABLE guests ADD COLUMN IF NOT EXISTS kids_count INTEGER DEFAULT 0;
                    ALTER TABLE guests ADD COLUMN IF NOT EXISTS kids_ages JSONB DEFAULT '[]'::jsonb;
                    ALTER TABLE guests ADD COLUMN IF NOT EXISTS veg_count INTEGER;
                    ALTER TABLE guests ADD COLUMN IF NOT EXISTS non_veg_count INTEGER;

                    CREATE TABLE IF NOT EXISTS event_party_photos (
                        id UUID PRIMARY KEY,
                        event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                        guest_id UUID,
                        uploader_name VARCHAR(120) NOT NULL,
                        uploader_role VARCHAR(20) DEFAULT 'guest',
                        image_url TEXT NOT NULL,
                        cloudinary_public_id VARCHAR(255),
                        caption VARCHAR(200),
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    );
                    CREATE INDEX IF NOT EXISTS idx_event_party_photos_event
                        ON event_party_photos(event_id, created_at DESC);

                    CREATE TABLE IF NOT EXISTS event_party_games (
                        id UUID PRIMARY KEY,
                        event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                        game_type VARCHAR(32) NOT NULL,
                        title VARCHAR(160) NOT NULL,
                        status VARCHAR(24) NOT NULL DEFAULT 'lobby',
                        state JSONB NOT NULL DEFAULT '{}'::jsonb,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    );
                    CREATE INDEX IF NOT EXISTS idx_event_party_games_event
                        ON event_party_games(event_id, created_at DESC);

                    CREATE TABLE IF NOT EXISTS event_party_game_players (
                        id UUID PRIMARY KEY,
                        game_id UUID NOT NULL REFERENCES event_party_games(id) ON DELETE CASCADE,
                        event_id UUID NOT NULL,
                        guest_id UUID NOT NULL,
                        display_name VARCHAR(80) NOT NULL,
                        ticket JSONB,
                        marked JSONB DEFAULT '[]'::jsonb,
                        score INTEGER DEFAULT 0,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        UNIQUE (game_id, guest_id)
                    );
                    CREATE INDEX IF NOT EXISTS idx_event_party_game_players_game
                        ON event_party_game_players(game_id, score DESC);

                    ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
                    ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
                        CHECK (type IN ('guest_added', 'event_wall_post', 'rsvp_update', 'party_photo', 'event_reminder'));
                `);
                await client.query('SELECT 1 FROM shared_invite_backdrops LIMIT 1');
            } catch (err) {
                console.log('Running 20261228_magic_invites migration...');
                const migrationPath = join(__dirname, './migrations/20261228_magic_invites.sql');
                const migrationSql = await fs.readFile(migrationPath, 'utf8');
                await client.query(migrationSql);
                await client.query('ALTER TABLE events ADD COLUMN IF NOT EXISTS cover_image_url TEXT;');
                console.log('✓ Ran 20261228_magic_invites migration');
            }


        } catch (err) {
            console.warn('⚠️  Database tables may not exist. Run migrations manually if needed.');
        }

        client.release();
    } catch (error) {
        console.error('Database initialization error:', error);
        throw error;
    }
}

// Query helper function
export async function query(text, params) {
    const start = Date.now();
    try {
        const res = await pool.query(text, params);
        const duration = Date.now() - start;
        // Only log slow queries (> 1000ms)
        if (duration > 1000) {
            console.warn('Slow query detected', { duration, rows: res.rowCount });
        }
        return res;
    } catch (error) {
        console.error('Query error:', error);
        throw error;
    }
}

// Transaction helper
export async function transaction(callback) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await callback(client);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

export default pool;
