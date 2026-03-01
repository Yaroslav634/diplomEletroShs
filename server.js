// server.js - ПОЛНЫЙ РАБОЧИЙ СЕРВЕР С ИСПРАВЛЕННОЙ ОБРАБОТКОЙ СТАТУСОВ
const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcrypt');
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const net = require('net');
require('dotenv').config();

const app = express();
const SALT_ROUNDS = 10;
const SESSION_SECRET = 'electroshield_secret_key_2026';

// Функция поиска свободного порта
function findFreePort(startPort = 3000) {
    return new Promise((resolve) => {
        const server = net.createServer();
        server.listen(startPort, () => {
            const port = server.address().port;
            server.close(() => resolve(port));
        });
        server.on('error', () => {
            findFreePort(startPort + 1).then(resolve);
        });
    });
}

// Конфигурация БД
const dbConfig = {
    host: 'cfif31.ru',
    port: 3306,
    database: 'ISPr25-24_LobanovYV_electroschield_bd',
    user: 'ISPr25-24_LobanovYV',
    password: 'ISPr25-24_LobanovYV',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    ssl: { rejectUnauthorized: false },
    connectTimeout: 10000
};

let pool = null;
let isConnected = false;
let currentPort = null;

// Подключение к MySQL
async function connectToMySQL() {
    try {
        console.log('🔄 Подключение к удалённому MySQL серверу...');
        console.log(`   Хост: ${dbConfig.host}`);
        console.log(`   База: ${dbConfig.database}`);
        console.log(`   Пользователь: ${dbConfig.user}`);
        
        pool = mysql.createPool(dbConfig);
        const connection = await pool.getConnection();
        
        console.log('✅ УСПЕШНО ПОДКЛЮЧЕНО К MySQL!');
        
        await checkAndCreateTables(connection);
        
        connection.release();
        isConnected = true;
        return true;
        
    } catch (error) {
        console.error('❌ НЕ УДАЛОСЬ ПОДКЛЮЧИТЬСЯ К MySQL:', error.message);
        console.error('   Проверьте доступность сервера и правильность учетных данных');
        process.exit(1);
    }
}

// Создание таблиц
async function checkAndCreateTables(connection) {
    try {
        console.log('📦 Проверка и создание таблиц...');
        
        // Таблица пользователей
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(50) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                email VARCHAR(100) UNIQUE NOT NULL,
                full_name VARCHAR(100) NOT NULL,
                phone VARCHAR(20),
                role ENUM('admin', 'manager', 'user') DEFAULT 'user',
                is_active BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                last_login TIMESTAMP NULL
            )
        `);
        console.log('✅ Таблица users проверена');
        
        // Таблица категорий
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS categories (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                description TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('✅ Таблица categories проверена');
        
        // Таблица компонентов
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS components (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(200) NOT NULL,
                description TEXT,
                price DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                category_id INT,
                power_rating VARCHAR(50),
                voltage VARCHAR(50),
                manufacturer VARCHAR(100),
                in_stock BOOLEAN DEFAULT TRUE,
                image_url VARCHAR(255),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
            )
        `);
        console.log('✅ Таблица components проверена');
        
        // Таблица услуг
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS services (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(200) NOT NULL,
                description TEXT,
                price DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                calculation_type ENUM('fixed', 'percentage') DEFAULT 'fixed',
                is_active BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('✅ Таблица services проверена');
        
        // Таблица заказов
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS orders (
                id INT AUTO_INCREMENT PRIMARY KEY,
                order_number VARCHAR(50) UNIQUE NOT NULL,
                user_id INT,
                customer_name VARCHAR(200) NOT NULL,
                customer_email VARCHAR(100),
                customer_phone VARCHAR(20),
                customer_address TEXT,
                delivery_method ENUM('pickup', 'delivery') DEFAULT 'pickup',
                delivery_address TEXT,
                payment_method ENUM('cash', 'card', 'invoice') DEFAULT 'cash',
                status ENUM('new', 'processing', 'confirmed', 'manufacturing', 'ready', 'delivered', 'completed', 'cancelled') DEFAULT 'new',
                priority ENUM('low', 'medium', 'high', 'urgent') DEFAULT 'medium',
                total_amount DECIMAL(10,2) DEFAULT 0.00,
                discount DECIMAL(10,2) DEFAULT 0.00,
                final_amount DECIMAL(10,2) DEFAULT 0.00,
                comments TEXT,
                manager_comments TEXT,
                manager_id INT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                completed_at TIMESTAMP NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
                FOREIGN KEY (manager_id) REFERENCES users(id) ON DELETE SET NULL
            )
        `);
        console.log('✅ Таблица orders проверена');
        
        // Таблица конфигураций
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS configurations (
                id INT AUTO_INCREMENT PRIMARY KEY,
                order_id INT UNIQUE,
                config_name VARCHAR(200) NOT NULL,
                total_price DECIMAL(10,2) NOT NULL,
                description TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
            )
        `);
        console.log('✅ Таблица configurations проверена');
        
        // Таблица конфигурация_компоненты
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS configuration_components (
                id INT AUTO_INCREMENT PRIMARY KEY,
                config_id INT,
                component_id INT,
                quantity INT DEFAULT 1,
                unit_price DECIMAL(10,2),
                total_price DECIMAL(10,2),
                FOREIGN KEY (config_id) REFERENCES configurations(id) ON DELETE CASCADE,
                FOREIGN KEY (component_id) REFERENCES components(id) ON DELETE CASCADE
            )
        `);
        console.log('✅ Таблица configuration_components проверена');
        
        // Таблица конфигурация_услуги
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS configuration_services (
                id INT AUTO_INCREMENT PRIMARY KEY,
                config_id INT,
                service_id INT,
                quantity INT DEFAULT 1,
                unit_price DECIMAL(10,2),
                total_price DECIMAL(10,2),
                FOREIGN KEY (config_id) REFERENCES configurations(id) ON DELETE CASCADE,
                FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE
            )
        `);
        console.log('✅ Таблица configuration_services проверена');
        
        // Таблица истории заказов
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS order_history (
                id INT AUTO_INCREMENT PRIMARY KEY,
                order_id INT,
                old_status VARCHAR(50),
                new_status VARCHAR(50),
                changed_by INT,
                comment TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
                FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
            )
        `);
        console.log('✅ Таблица order_history проверена');
        
        console.log('✅ Все таблицы успешно созданы/проверены');
        
        // Заполняем начальными данными
        await seedInitialData(connection);
        
    } catch (error) {
        console.error('❌ Ошибка при создании таблиц:', error.message);
        throw error;
    }
}

// Заполнение начальными данными
async function seedInitialData(connection) {
    try {
        console.log('📦 Проверка наличия начальных данных...');
        
        // Проверяем наличие администратора
        const [admin] = await connection.execute('SELECT * FROM users WHERE username = "admin"');
        if (admin.length === 0) {
            console.log('   Создаю администратора...');
            const adminPass = await bcrypt.hash('admin123', SALT_ROUNDS);
            await connection.execute(`
                INSERT INTO users (username, password, email, full_name, phone, role, is_active) VALUES
                ('admin', ?, 'admin@electroshield.ru', 'Администратор', '+7 (846) 123-45-67', 'admin', TRUE)
            `, [adminPass]);
            console.log('   ✅ Администратор создан (admin/admin123)');
        }
        
        // Проверяем наличие менеджера
        const [manager] = await connection.execute('SELECT * FROM users WHERE username = "manager"');
        if (manager.length === 0) {
            console.log('   Создаю менеджера...');
            const managerPass = await bcrypt.hash('manager123', SALT_ROUNDS);
            await connection.execute(`
                INSERT INTO users (username, password, email, full_name, phone, role, is_active) VALUES
                ('manager', ?, 'manager@electroshield.ru', 'Менеджер', '+7 (846) 123-45-68', 'manager', TRUE)
            `, [managerPass]);
            console.log('   ✅ Менеджер создан (manager/manager123)');
        }
        
        // Проверяем наличие пользователя
        const [user] = await connection.execute('SELECT * FROM users WHERE username = "user"');
        if (user.length === 0) {
            console.log('   Создаю пользователя...');
            const userPass = await bcrypt.hash('user123', SALT_ROUNDS);
            await connection.execute(`
                INSERT INTO users (username, password, email, full_name, phone, role, is_active) VALUES
                ('user', ?, 'user@electroshield.ru', 'Пользователь', '+7 (846) 123-45-69', 'user', TRUE)
            `, [userPass]);
            console.log('   ✅ Пользователь создан (user/user123)');
        }
        
        // Проверяем наличие категорий
        const [categories] = await connection.execute('SELECT COUNT(*) as count FROM categories');
        if (categories[0].count === 0) {
            console.log('   Создаю категории...');
            await connection.execute(`
                INSERT INTO categories (name, description) VALUES
                ('Вводно-распределительные устройства', 'Устройства для ввода и распределения электроэнергии'),
                ('Силовые щиты', 'Щиты для распределения силовой нагрузки'),
                ('Щиты освещения', 'Щиты управления освещением'),
                ('Автоматические выключатели', 'Защитные устройства'),
                ('Устройства защитного отключения', 'УЗО для защиты от токов утечки'),
                ('Контакторы и пускатели', 'Устройства управления нагрузкой'),
                ('Шкафы и корпуса', 'Корпуса для оборудования')
            `);
            console.log('   ✅ Категории созданы');
        }
        
        // Проверяем наличие компонентов
        const [components] = await connection.execute('SELECT COUNT(*) as count FROM components');
        if (components[0].count === 0) {
            console.log('   Создаю компоненты...');
            await connection.execute(`
                INSERT INTO components (name, description, price, category_id, manufacturer, in_stock) VALUES
                ('Щит ВРУ-1', 'Вводно-распределительное устройство на 250А', 45000.00, 1, 'Электрощит-Самара', TRUE),
                ('Щит силовой ШР-11', 'Силовой распределительный щит на 12 групп', 32000.00, 2, 'Электрощит-Самара', TRUE),
                ('Щит освещения ЩО-31', 'Щит освещения на 6 групп', 18500.00, 3, 'Электрощит-Самара', TRUE),
                ('Автомат ABB S203 C25', 'Автоматический выключатель 25А', 1850.00, 4, 'ABB', TRUE),
                ('Автомат ABB S203 C40', 'Автоматический выключатель 40А', 2100.00, 4, 'ABB', TRUE),
                ('УЗО ABB F202 AC-40/0.03', 'Устройство защитного отключения 40А', 3200.00, 5, 'ABB', TRUE),
                ('Контактор ABB ESB24-40', 'Контактор 40А', 4500.00, 6, 'ABB', TRUE),
                ('Шкаф настенный 800x600x250', 'Металлический шкаф', 12000.00, 7, 'Электрощит-Самара', TRUE)
            `);
            console.log('   ✅ Компоненты созданы');
        }
        
        // Проверяем наличие услуг
        const [services] = await connection.execute('SELECT COUNT(*) as count FROM services');
        if (services[0].count === 0) {
            console.log('   Создаю услуги...');
            await connection.execute(`
                INSERT INTO services (name, description, price, calculation_type, is_active) VALUES
                ('Проектирование', 'Разработка проектной документации', 15000.00, 'fixed', TRUE),
                ('Монтаж', 'Установка и подключение оборудования', 20000.00, 'fixed', TRUE),
                ('Пусконаладка', 'Пуско-наладочные работы', 18000.00, 'fixed', TRUE),
                ('Доставка по городу', 'Доставка по Самаре', 5000.00, 'fixed', TRUE),
                ('Сервисное обслуживание', 'Годовое обслуживание', 12000.00, 'fixed', TRUE)
            `);
            console.log('   ✅ Услуги созданы');
        }
        
        console.log('✅ Все начальные данные загружены');
        
    } catch (error) {
        console.error('❌ Ошибка при загрузке начальных данных:', error.message);
    }
}

// Настройка CORS и сессий
app.use(cors({
    origin: true,
    credentials: true,
    exposedHeaders: ['set-cookie']
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname)));

// Настройка сессий
app.use(session({
    secret: SESSION_SECRET,
    resave: true,
    saveUninitialized: true,
    rolling: true,
    cookie: {
        maxAge: 1000 * 60 * 60 * 24,
        httpOnly: true,
        secure: false,
        sameSite: 'lax'
    }
}));

// Мидлвар для логирования
app.use((req, res, next) => {
    console.log(`📝 [${new Date().toISOString()}] ${req.method} ${req.url}`);
    if (req.session && req.session.userId) {
        console.log(`   👤 Пользователь: ${req.session.userId} (${req.session.userRole})`);
    }
    next();
});

// Мидлвар для проверки авторизации
function isAuthenticated(req, res, next) {
    if (req.session && req.session.userId) {
        return next();
    }
    res.status(401).json({ success: false, message: 'Необходима авторизация' });
}

// Мидлвар для проверки роли менеджера или админа
function isManagerOrAdmin(req, res, next) {
    if (req.session && req.session.userId && (req.session.userRole === 'manager' || req.session.userRole === 'admin')) {
        return next();
    }
    res.status(403).json({ success: false, message: 'Недостаточно прав' });
}

// Мидлвар для проверки роли администратора
function isAdmin(req, res, next) {
    if (req.session && req.session.userId && req.session.userRole === 'admin') {
        return next();
    }
    res.status(403).json({ success: false, message: 'Требуются права администратора' });
}

// ============ API МАРШРУТЫ ============

// Проверка подключения
app.get('/api/test', async (req, res) => {
    try {
        const connection = await pool.getConnection();
        const [result] = await connection.execute('SELECT 1 as test');
        connection.release();
        
        res.json({
            success: true,
            message: 'Сервер работает, подключение к БД активно',
            database: {
                connected: true,
                name: dbConfig.database,
                host: dbConfig.host
            },
            session: req.session && req.session.userId ? true : false,
            user: req.session?.userName || null,
            role: req.session?.userRole || null
        });
    } catch (error) {
        res.json({
            success: false,
            message: 'Ошибка подключения к БД',
            error: error.message
        });
    }
});

// РЕГИСТРАЦИЯ
app.post('/api/register', async (req, res) => {
    try {
        const { username, password, email, full_name, phone } = req.body;
        
        if (!username || !password || !email || !full_name) {
            return res.status(400).json({
                success: false,
                message: 'Заполните все обязательные поля'
            });
        }
        
        if (password.length < 6) {
            return res.status(400).json({
                success: false,
                message: 'Пароль должен быть не менее 6 символов'
            });
        }
        
        const connection = await pool.getConnection();
        
        const [existing] = await connection.execute(
            'SELECT id FROM users WHERE username = ? OR email = ?',
            [username, email]
        );
        
        if (existing.length > 0) {
            connection.release();
            return res.status(400).json({
                success: false,
                message: 'Пользователь с таким именем или email уже существует'
            });
        }
        
        const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);
        
        const [result] = await connection.execute(
            `INSERT INTO users (username, password, email, full_name, phone, role, is_active) 
             VALUES (?, ?, ?, ?, ?, 'user', TRUE)`,
            [username, hashedPassword, email, full_name, phone || null]
        );
        
        connection.release();
        
        res.json({
            success: true,
            message: 'Регистрация успешна! Теперь вы можете войти.',
            userId: result.insertId
        });
        
    } catch (error) {
        console.error('Ошибка регистрации:', error);
        res.status(500).json({
            success: false,
            message: 'Ошибка при регистрации: ' + error.message
        });
    }
});

// АВТОРИЗАЦИЯ
app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        
        console.log(`🔑 Попытка входа: ${username}`);
        
        if (!username || !password) {
            return res.status(400).json({
                success: false,
                message: 'Введите имя пользователя и пароль'
            });
        }
        
        const connection = await pool.getConnection();
        
        const [users] = await connection.execute(
            'SELECT * FROM users WHERE username = ? AND is_active = TRUE',
            [username]
        );
        
        if (users.length === 0) {
            connection.release();
            console.log(`❌ Пользователь не найден: ${username}`);
            return res.json({ 
                success: false, 
                message: 'Неверное имя пользователя или пароль' 
            });
        }
        
        const user = users[0];
        console.log(`   Найден пользователь: ${user.username}, роль: ${user.role}`);
        
        let validPassword = false;
        try {
            validPassword = await bcrypt.compare(password, user.password);
        } catch (e) {
            console.error('Ошибка сравнения паролей:', e);
            connection.release();
            return res.json({ 
                success: false, 
                message: 'Ошибка при проверке пароля' 
            });
        }
        
        if (!validPassword) {
            connection.release();
            console.log(`❌ Неверный пароль для: ${username}`);
            return res.json({ 
                success: false, 
                message: 'Неверное имя пользователя или пароль' 
            });
        }
        
        await connection.execute(
            'UPDATE users SET last_login = NOW() WHERE id = ?',
            [user.id]
        );
        
        connection.release();
        
        req.session.userId = user.id;
        req.session.userName = user.full_name;
        req.session.userRole = user.role;
        
        req.session.save((err) => {
            if (err) {
                console.error('❌ Ошибка сохранения сессии:', err);
            }
        });
        
        console.log(`✅ УСПЕШНЫЙ ВХОД: ${username} (${user.role})`);
        
        res.json({
            success: true,
            message: 'Вход выполнен успешно',
            user: {
                id: user.id,
                username: user.username,
                full_name: user.full_name,
                email: user.email,
                phone: user.phone,
                role: user.role
            }
        });
        
    } catch (error) {
        console.error('❌ Ошибка авторизации:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Ошибка при авторизации: ' + error.message 
        });
    }
});

// Выход
app.post('/api/logout', (req, res) => {
    const userId = req.session?.userId;
    console.log(`🚪 Выход пользователя: ${userId}`);
    
    req.session.destroy((err) => {
        if (err) {
            console.error('❌ Ошибка при выходе:', err);
            return res.status(500).json({ 
                success: false, 
                message: 'Ошибка при выходе' 
            });
        }
        res.clearCookie('connect.sid');
        console.log('✅ Выход выполнен успешно');
        res.json({ 
            success: true, 
            message: 'Выход выполнен успешно' 
        });
    });
});

// Текущий пользователь
app.get('/api/me', async (req, res) => {
    if (!req.session || !req.session.userId) {
        return res.json({ 
            success: false, 
            authenticated: false,
            message: 'Не авторизован'
        });
    }
    
    try {
        const connection = await pool.getConnection();
        
        const [users] = await connection.execute(
            'SELECT id, username, email, full_name, phone, role, is_active FROM users WHERE id = ?',
            [req.session.userId]
        );
        
        connection.release();
        
        if (users.length === 0) {
            return res.json({ 
                success: false, 
                authenticated: false,
                message: 'Пользователь не найден'
            });
        }
        
        const user = users[0];
        
        if (!user.is_active) {
            req.session.destroy();
            return res.json({
                success: false,
                authenticated: false,
                message: 'Пользователь заблокирован'
            });
        }
        
        res.json({
            success: true,
            authenticated: true,
            user: user
        });
        
    } catch (error) {
        console.error('❌ Ошибка получения пользователя:', error);
        res.json({ 
            success: false, 
            authenticated: false,
            message: 'Ошибка при получении данных пользователя'
        });
    }
});

// ============ API ДЛЯ КАТЕГОРИЙ ============

// Получение всех категорий
app.get('/api/categories', async (req, res) => {
    try {
        const connection = await pool.getConnection();
        const [rows] = await connection.execute('SELECT * FROM categories ORDER BY name');
        connection.release();
        res.json(rows);
    } catch (error) {
        console.error('Ошибка загрузки категорий:', error);
        res.status(500).json([]);
    }
});

// Получение одной категории по ID
app.get('/api/categories/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const connection = await pool.getConnection();
        
        const [categories] = await connection.execute(
            'SELECT * FROM categories WHERE id = ?',
            [id]
        );
        
        connection.release();
        
        if (categories.length === 0) {
            return res.status(404).json({ 
                success: false, 
                message: 'Категория не найдена' 
            });
        }
        
        res.json({
            success: true,
            category: categories[0]
        });
        
    } catch (error) {
        console.error('Ошибка получения категории:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Ошибка при получении категории' 
        });
    }
});

// Добавление категории
app.post('/api/categories', isAdmin, async (req, res) => {
    try {
        const { name, description } = req.body;
        
        if (!name || name.trim() === '') {
            return res.status(400).json({ 
                success: false, 
                message: 'Название категории обязательно' 
            });
        }
        
        const connection = await pool.getConnection();
        
        const [result] = await connection.execute(
            'INSERT INTO categories (name, description) VALUES (?, ?)',
            [name.trim(), description || null]
        );
        
        connection.release();
        
        res.json({
            success: true,
            message: 'Категория добавлена',
            id: result.insertId
        });
        
    } catch (error) {
        console.error('Ошибка добавления категории:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Ошибка при добавлении категории' 
        });
    }
});

// Обновление категории
app.put('/api/categories/:id', isAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        const { name, description } = req.body;
        
        if (!name || name.trim() === '') {
            return res.status(400).json({ 
                success: false, 
                message: 'Название категории обязательно' 
            });
        }
        
        const connection = await pool.getConnection();
        
        const [result] = await connection.execute(
            'UPDATE categories SET name = ?, description = ? WHERE id = ?',
            [name.trim(), description || null, id]
        );
        
        connection.release();
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ 
                success: false, 
                message: 'Категория не найдена' 
            });
        }
        
        res.json({
            success: true,
            message: 'Категория обновлена'
        });
        
    } catch (error) {
        console.error('Ошибка обновления категории:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Ошибка при обновлении категории' 
        });
    }
});

// Удаление категории
app.delete('/api/categories/:id', isAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        const connection = await pool.getConnection();
        
        const [components] = await connection.execute(
            'SELECT COUNT(*) as count FROM components WHERE category_id = ?',
            [id]
        );
        
        if (components[0].count > 0) {
            connection.release();
            return res.status(400).json({ 
                success: false, 
                message: 'Нельзя удалить категорию, в которой есть компоненты' 
            });
        }
        
        const [result] = await connection.execute(
            'DELETE FROM categories WHERE id = ?',
            [id]
        );
        
        connection.release();
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ 
                success: false, 
                message: 'Категория не найдена' 
            });
        }
        
        res.json({
            success: true,
            message: 'Категория удалена'
        });
        
    } catch (error) {
        console.error('Ошибка удаления категории:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Ошибка при удалении категории' 
        });
    }
});

// ============ API ДЛЯ КОМПОНЕНТОВ ============

// Получение всех компонентов
app.get('/api/components', async (req, res) => {
    try {
        const { category_id, search } = req.query;
        
        let sql = 'SELECT c.*, cat.name as category_name FROM components c LEFT JOIN categories cat ON c.category_id = cat.id WHERE 1=1';
        const params = [];
        
        if (category_id) {
            sql += ' AND c.category_id = ?';
            params.push(category_id);
        }
        
        if (search) {
            sql += ' AND (c.name LIKE ? OR c.description LIKE ? OR c.manufacturer LIKE ?)';
            const searchParam = `%${search}%`;
            params.push(searchParam, searchParam, searchParam);
        }
        
        sql += ' ORDER BY c.name';
        
        const connection = await pool.getConnection();
        const [rows] = await connection.execute(sql, params);
        connection.release();
        
        res.json(rows);
    } catch (error) {
        console.error('Ошибка загрузки компонентов:', error);
        res.status(500).json([]);
    }
});

// Получение одного компонента по ID
app.get('/api/components/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const connection = await pool.getConnection();
        
        const [components] = await connection.execute(
            'SELECT c.*, cat.name as category_name FROM components c LEFT JOIN categories cat ON c.category_id = cat.id WHERE c.id = ?',
            [id]
        );
        
        connection.release();
        
        if (components.length === 0) {
            return res.status(404).json({ 
                success: false, 
                message: 'Компонент не найден' 
            });
        }
        
        res.json({
            success: true,
            component: components[0]
        });
        
    } catch (error) {
        console.error('Ошибка получения компонента:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Ошибка при получении компонента' 
        });
    }
});

// Добавление компонента
app.post('/api/components', isAdmin, async (req, res) => {
    try {
        const { 
            name, 
            description, 
            price, 
            category_id, 
            manufacturer, 
            power_rating, 
            voltage, 
            in_stock 
        } = req.body;
        
        if (!name || name.trim() === '') {
            return res.status(400).json({ 
                success: false, 
                message: 'Название компонента обязательно' 
            });
        }
        
        if (!price || price <= 0) {
            return res.status(400).json({ 
                success: false, 
                message: 'Цена должна быть больше 0' 
            });
        }
        
        const connection = await pool.getConnection();
        
        const [result] = await connection.execute(
            `INSERT INTO components 
             (name, description, price, category_id, manufacturer, power_rating, voltage, in_stock) 
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                name.trim(), 
                description || null, 
                price, 
                category_id || null, 
                manufacturer || null, 
                power_rating || null, 
                voltage || null, 
                in_stock ? 1 : 0
            ]
        );
        
        connection.release();
        
        res.json({
            success: true,
            message: 'Компонент добавлен',
            id: result.insertId
        });
        
    } catch (error) {
        console.error('Ошибка добавления компонента:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Ошибка при добавлении компонента' 
        });
    }
});

// Обновление компонента
app.put('/api/components/:id', isAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        const { 
            name, 
            description, 
            price, 
            category_id, 
            manufacturer, 
            power_rating, 
            voltage, 
            in_stock 
        } = req.body;
        
        if (!name || name.trim() === '') {
            return res.status(400).json({ 
                success: false, 
                message: 'Название компонента обязательно' 
            });
        }
        
        if (!price || price <= 0) {
            return res.status(400).json({ 
                success: false, 
                message: 'Цена должна быть больше 0' 
            });
        }
        
        const connection = await pool.getConnection();
        
        const [result] = await connection.execute(
            `UPDATE components SET 
             name = ?, description = ?, price = ?, category_id = ?, 
             manufacturer = ?, power_rating = ?, voltage = ?, in_stock = ?
             WHERE id = ?`,
            [
                name.trim(), 
                description || null, 
                price, 
                category_id || null, 
                manufacturer || null, 
                power_rating || null, 
                voltage || null, 
                in_stock ? 1 : 0,
                id
            ]
        );
        
        connection.release();
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ 
                success: false, 
                message: 'Компонент не найден' 
            });
        }
        
        res.json({
            success: true,
            message: 'Компонент обновлен'
        });
        
    } catch (error) {
        console.error('Ошибка обновления компонента:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Ошибка при обновлении компонента' 
        });
    }
});

// Удаление компонента
app.delete('/api/components/:id', isAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        const connection = await pool.getConnection();
        
        const [usage] = await connection.execute(
            'SELECT COUNT(*) as count FROM configuration_components WHERE component_id = ?',
            [id]
        );
        
        if (usage[0].count > 0) {
            connection.release();
            return res.status(400).json({ 
                success: false, 
                message: 'Нельзя удалить компонент, который используется в заказах' 
            });
        }
        
        const [result] = await connection.execute(
            'DELETE FROM components WHERE id = ?',
            [id]
        );
        
        connection.release();
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ 
                success: false, 
                message: 'Компонент не найден' 
            });
        }
        
        res.json({
            success: true,
            message: 'Компонент удален'
        });
        
    } catch (error) {
        console.error('Ошибка удаления компонента:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Ошибка при удалении компонента' 
        });
    }
});

// ============ API ДЛЯ УСЛУГ ============

app.get('/api/services', async (req, res) => {
    try {
        const connection = await pool.getConnection();
        const [rows] = await connection.execute('SELECT * FROM services WHERE is_active = TRUE ORDER BY name');
        connection.release();
        res.json(rows);
    } catch (error) {
        console.error('Ошибка загрузки услуг:', error);
        res.status(500).json([]);
    }
});

// ============ API ДЛЯ ЗАКАЗОВ ============

// СОЗДАНИЕ ЗАКАЗА
app.post('/api/orders', isAuthenticated, async (req, res) => {
    try {
        const { 
            customer_name, 
            customer_email, 
            customer_phone,
            customer_address,
            delivery_method,
            delivery_address,
            payment_method,
            config_name, 
            components, 
            services, 
            total_amount, 
            comments 
        } = req.body;
        
        console.log('📦 Получен запрос на создание заказа:', JSON.stringify(req.body, null, 2));
        
        if (!customer_name) {
            return res.status(400).json({ 
                success: false, 
                message: 'Укажите имя заказчика' 
            });
        }
        
        if (!components || !Array.isArray(components) || components.length === 0) {
            return res.status(400).json({ 
                success: false, 
                message: 'Добавьте хотя бы один компонент' 
            });
        }
        
        const connection = await pool.getConnection();
        
        try {
            const [userCheck] = await connection.execute(
                'SELECT id FROM users WHERE id = ?',
                [req.session.userId]
            );
            
            if (userCheck.length === 0) {
                connection.release();
                return res.status(400).json({
                    success: false,
                    message: 'Пользователь не найден в базе данных'
                });
            }
            
            let calculatedTotal = 0;
            
            if (components && components.length > 0) {
                components.forEach(comp => {
                    const quantity = parseInt(comp.quantity) || 1;
                    const price = parseFloat(comp.price) || 0;
                    calculatedTotal += price * quantity;
                });
            }
            
            if (services && services.length > 0) {
                services.forEach(service => {
                    const price = parseFloat(service.price) || 0;
                    calculatedTotal += price;
                });
            }
            
            const finalAmount = total_amount || calculatedTotal;
            const orderNumber = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
            
            const [orderResult] = await connection.execute(
                `INSERT INTO orders 
                 (order_number, user_id, customer_name, customer_email, customer_phone, 
                  customer_address, delivery_method, delivery_address, payment_method,
                  total_amount, final_amount, comments, status, created_at) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', NOW())`,
                [
                    orderNumber, 
                    req.session.userId, 
                    customer_name, 
                    customer_email || null, 
                    customer_phone || null,
                    customer_address || null,
                    delivery_method || 'pickup', 
                    delivery_address || null,
                    payment_method || 'cash', 
                    finalAmount, 
                    finalAmount, 
                    comments || null
                ]
            );
            
            const orderId = orderResult.insertId;
            
            const [configResult] = await connection.execute(
                `INSERT INTO configurations 
                 (order_id, config_name, total_price, description, created_at) 
                 VALUES (?, ?, ?, ?, NOW())`,
                [orderId, config_name || 'Основная конфигурация', finalAmount, comments || null]
            );
            
            const configId = configResult.insertId;
            
            for (const comp of components) {
                const quantity = parseInt(comp.quantity) || 1;
                const price = parseFloat(comp.price) || 0;
                const total = price * quantity;
                const componentId = parseInt(comp.id);
                
                await connection.execute(
                    `INSERT INTO configuration_components 
                     (config_id, component_id, quantity, unit_price, total_price) 
                     VALUES (?, ?, ?, ?, ?)`,
                    [configId, componentId, quantity, price, total]
                );
            }
            
            if (services && services.length > 0) {
                for (const serv of services) {
                    const price = parseFloat(serv.price) || 0;
                    const serviceId = parseInt(serv.id);
                    
                    await connection.execute(
                        `INSERT INTO configuration_services 
                         (config_id, service_id, quantity, unit_price, total_price) 
                         VALUES (?, ?, ?, ?, ?)`,
                        [configId, serviceId, 1, price, price]
                    );
                }
            }
            
            await connection.execute(
                `INSERT INTO order_history (order_id, new_status, changed_by, comment, created_at) 
                 VALUES (?, 'new', ?, 'Заказ создан', NOW())`,
                [orderId, req.session.userId]
            );
            
            connection.release();
            
            res.json({
                success: true,
                message: 'Заказ успешно создан',
                orderId: orderId,
                orderNumber: orderNumber,
                totalAmount: finalAmount
            });
            
        } catch (error) {
            connection.release();
            console.error('❌ Ошибка БД при создании заказа:', error);
            res.status(500).json({ 
                success: false, 
                message: 'Ошибка базы данных: ' + error.message 
            });
        }
        
    } catch (error) {
        console.error('❌ Критическая ошибка:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Ошибка сервера: ' + error.message 
        });
    }
});

// Получение заказов пользователя
app.get('/api/my-orders', isAuthenticated, async (req, res) => {
    try {
        const connection = await pool.getConnection();
        
        let query = '';
        let params = [];
        
        if (req.session.userRole === 'admin' || req.session.userRole === 'manager') {
            query = `
                SELECT o.*, u.full_name as user_name
                FROM orders o
                LEFT JOIN users u ON o.user_id = u.id
                ORDER BY o.created_at DESC
            `;
        } else {
            query = `
                SELECT o.*
                FROM orders o
                WHERE o.user_id = ?
                ORDER BY o.created_at DESC
            `;
            params = [req.session.userId];
        }
        
        const [orders] = await connection.execute(query, params);
        connection.release();
        
        res.json(orders);
        
    } catch (error) {
        console.error('Ошибка получения заказов:', error);
        res.status(500).json([]);
    }
});

// Получение конкретного заказа
app.get('/api/orders/:id', isAuthenticated, async (req, res) => {
    try {
        const orderId = req.params.id;
        const connection = await pool.getConnection();
        
        const [orders] = await connection.execute(`
            SELECT o.*, u.full_name as user_name, u.email as user_email,
                   m.full_name as manager_name
            FROM orders o
            LEFT JOIN users u ON o.user_id = u.id
            LEFT JOIN users m ON o.manager_id = m.id
            WHERE o.id = ?
        `, [orderId]);
        
        if (orders.length === 0) {
            connection.release();
            return res.status(404).json({ 
                success: false, 
                message: 'Заказ не найден' 
            });
        }
        
        const order = orders[0];
        
        if (req.session.userRole !== 'admin' && 
            req.session.userRole !== 'manager' && 
            order.user_id !== req.session.userId) {
            connection.release();
            return res.status(403).json({ 
                success: false, 
                message: 'Доступ запрещен' 
            });
        }
        
        const [configs] = await connection.execute(
            'SELECT * FROM configurations WHERE order_id = ?',
            [orderId]
        );
        
        let config = null;
        let components = [];
        let services = [];
        
        if (configs.length > 0) {
            config = configs[0];
            
            const [compRows] = await connection.execute(`
                SELECT cc.*, c.name, c.description, c.manufacturer, c.power_rating, c.voltage
                FROM configuration_components cc
                JOIN components c ON cc.component_id = c.id
                WHERE cc.config_id = ?
            `, [config.id]);
            
            components = compRows;
            
            const [servRows] = await connection.execute(`
                SELECT cs.*, s.name, s.description
                FROM configuration_services cs
                JOIN services s ON cs.service_id = s.id
                WHERE cs.config_id = ?
            `, [config.id]);
            
            services = servRows;
        }
        
        const [history] = await connection.execute(`
            SELECT h.*, u.full_name as changed_by_name
            FROM order_history h
            LEFT JOIN users u ON h.changed_by = u.id
            WHERE h.order_id = ?
            ORDER BY h.created_at DESC
        `, [orderId]);
        
        connection.release();
        
        res.json({
            success: true,
            order,
            config,
            components,
            services,
            history
        });
        
    } catch (error) {
        console.error('Ошибка получения заказа:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Ошибка при получении заказа' 
        });
    }
});

// ============ ОБНОВЛЕНИЕ СТАТУСА ЗАКАЗА (ИСПРАВЛЕНО) ============
app.put('/api/orders/:id/status', isManagerOrAdmin, async (req, res) => {
    try {
        const orderId = req.params.id;
        const { status, comment } = req.body;
        
        console.log('='.repeat(50));
        console.log('🔄 ЗАПРОС НА ИЗМЕНЕНИЕ СТАТУСА');
        console.log('📌 ID заказа:', orderId);
        console.log('📌 Новый статус:', status);
        console.log('📌 Комментарий:', comment);
        console.log('📌 Пользователь:', req.session.userId);
        
        // Валидация обязательных полей
        if (!status) {
            console.log('❌ Ошибка: не указан статус');
            return res.status(400).json({ 
                success: false, 
                message: 'Не указан статус заказа' 
            });
        }
        
        // Валидация статуса
        const validStatuses = ['new', 'processing', 'confirmed', 'manufacturing', 'ready', 'delivered', 'completed', 'cancelled'];
        if (!validStatuses.includes(status)) {
            console.log('❌ Ошибка: некорректный статус:', status);
            return res.status(400).json({ 
                success: false, 
                message: 'Некорректный статус. Допустимые значения: ' + validStatuses.join(', ')
            });
        }
        
        const connection = await pool.getConnection();
        await connection.beginTransaction();
        
        try {
            // Получаем текущий статус
            const [orders] = await connection.execute(
                'SELECT status, order_number FROM orders WHERE id = ?',
                [orderId]
            );
            
            if (orders.length === 0) {
                await connection.rollback();
                connection.release();
                console.log('❌ Ошибка: заказ не найден, ID:', orderId);
                return res.status(404).json({ 
                    success: false, 
                    message: 'Заказ не найден' 
                });
            }
            
            const oldStatus = orders[0].status;
            const orderNumber = orders[0].order_number;
            
            // Если статус не изменился
            if (oldStatus === status) {
                await connection.rollback();
                connection.release();
                console.log('⚠️ Статус не изменился');
                return res.json({
                    success: true,
                    message: 'Статус уже установлен',
                    oldStatus,
                    newStatus: status
                });
            }
            
            // Обновляем статус
            await connection.execute(
                'UPDATE orders SET status = ?, updated_at = NOW() WHERE id = ?',
                [status, orderId]
            );
            
            // Если статус "completed", устанавливаем дату завершения
            if (status === 'completed') {
                await connection.execute(
                    'UPDATE orders SET completed_at = NOW() WHERE id = ?',
                    [orderId]
                );
            }
            
            // Формируем комментарий для истории
            const historyComment = comment || `Статус изменен с ${oldStatus} на ${status}`;
            
            // Записываем в историю
            await connection.execute(
                `INSERT INTO order_history 
                 (order_id, old_status, new_status, changed_by, comment, created_at) 
                 VALUES (?, ?, ?, ?, ?, NOW())`,
                [orderId, oldStatus, status, req.session.userId, historyComment]
            );
            
            await connection.commit();
            connection.release();
            
            console.log(`✅ Статус заказа ${orderNumber} изменен с ${oldStatus} на ${status}`);
            console.log('='.repeat(50));
            
            res.json({
                success: true,
                message: 'Статус заказа обновлен',
                oldStatus,
                newStatus: status
            });
            
        } catch (error) {
            await connection.rollback();
            connection.release();
            console.error('❌ Ошибка БД при обновлении статуса:', error);
            console.log('='.repeat(50));
            
            res.status(500).json({
                success: false,
                message: 'Ошибка базы данных: ' + error.message
            });
        }
        
    } catch (error) {
        console.error('❌ Критическая ошибка при обновлении статуса:', error);
        console.log('='.repeat(50));
        
        res.status(500).json({
            success: false,
            message: 'Ошибка сервера: ' + error.message
        });
    }
});

// ============ API ДЛЯ ПОЛЬЗОВАТЕЛЕЙ ============

// Получение всех пользователей
app.get('/api/users', isAdmin, async (req, res) => {
    try {
        const connection = await pool.getConnection();
        
        const [users] = await connection.execute(`
            SELECT id, username, email, full_name, phone, role, is_active, 
                   DATE_FORMAT(created_at, '%d.%m.%Y') as created_at
            FROM users 
            ORDER BY created_at DESC
        `);
        
        connection.release();
        
        res.json(users);
    } catch (error) {
        console.error('Ошибка получения пользователей:', error);
        res.status(500).json([]);
    }
});

// Блокировка/разблокировка пользователя
app.post('/api/users/:id/toggle', isAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        const connection = await pool.getConnection();
        
        const [users] = await connection.execute(
            'SELECT is_active FROM users WHERE id = ?',
            [id]
        );
        
        if (users.length === 0) {
            connection.release();
            return res.status(404).json({ 
                success: false, 
                message: 'Пользователь не найден' 
            });
        }
        
        const newStatus = !users[0].is_active;
        
        await connection.execute(
            'UPDATE users SET is_active = ? WHERE id = ?',
            [newStatus ? 1 : 0, id]
        );
        
        connection.release();
        
        res.json({
            success: true,
            message: `Пользователь ${newStatus ? 'разблокирован' : 'заблокирован'}`,
            is_active: newStatus
        });
        
    } catch (error) {
        console.error('Ошибка изменения статуса пользователя:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Ошибка при изменении статуса' 
        });
    }
});

// ============ API ДЛЯ СТАТИСТИКИ ============

app.get('/api/stats', async (req, res) => {
    try {
        const connection = await pool.getConnection();
        
        const [orderCount] = await connection.execute('SELECT COUNT(*) as count FROM orders');
        const [newOrders] = await connection.execute('SELECT COUNT(*) as count FROM orders WHERE status = "new"');
        const [processingOrders] = await connection.execute('SELECT COUNT(*) as count FROM orders WHERE status IN ("processing", "confirmed", "manufacturing", "ready", "delivered")');
        const [completedOrders] = await connection.execute('SELECT COUNT(*) as count FROM orders WHERE status = "completed"');
        const [componentCount] = await connection.execute('SELECT COUNT(*) as count FROM components');
        
        connection.release();
        
        res.json({
            totalOrders: orderCount[0].count,
            newOrders: newOrders[0].count,
            processingOrders: processingOrders[0].count,
            completedOrders: completedOrders[0].count,
            totalComponents: componentCount[0].count
        });
        
    } catch (error) {
        console.error('Ошибка статистики:', error);
        res.json({
            totalOrders: 0,
            newOrders: 0,
            processingOrders: 0,
            completedOrders: 0,
            totalComponents: 0
        });
    }
});

// ============ УДАЛЕНИЕ ЗАКАЗА (ТОЛЬКО ДЛЯ АДМИНА) ============
app.delete('/api/orders/:id', isAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        const connection = await pool.getConnection();
        
        await connection.beginTransaction();
        
        try {
            await connection.execute('DELETE FROM configuration_services WHERE config_id IN (SELECT id FROM configurations WHERE order_id = ?)', [id]);
            await connection.execute('DELETE FROM configuration_components WHERE config_id IN (SELECT id FROM configurations WHERE order_id = ?)', [id]);
            await connection.execute('DELETE FROM configurations WHERE order_id = ?', [id]);
            await connection.execute('DELETE FROM order_history WHERE order_id = ?', [id]);
            
            const [result] = await connection.execute('DELETE FROM orders WHERE id = ?', [id]);
            
            await connection.commit();
            connection.release();
            
            if (result.affectedRows === 0) {
                return res.status(404).json({ success: false, message: 'Заказ не найден' });
            }
            
            res.json({ success: true, message: 'Заказ удален' });
            
        } catch (error) {
            await connection.rollback();
            connection.release();
            throw error;
        }
        
    } catch (error) {
        console.error('Ошибка удаления заказа:', error);
        res.status(500).json({ success: false, message: 'Ошибка при удалении заказа' });
    }
});

// ============ ВРЕМЕННЫЙ ENDPOINT ДЛЯ СБРОСА ПАРОЛЯ АДМИНА ============
app.post('/api/reset-admin', async (req, res) => {
    try {
        const { username, newPassword } = req.body;
        
        if (!username || !newPassword) {
            return res.status(400).json({ 
                success: false, 
                message: 'Укажите имя пользователя и новый пароль' 
            });
        }
        
        const connection = await pool.getConnection();
        
        const [users] = await connection.execute('SELECT * FROM users WHERE username = ?', [username]);
        
        if (users.length === 0) {
            connection.release();
            return res.status(404).json({ 
                success: false, 
                message: 'Пользователь не найден' 
            });
        }
        
        const user = users[0];
        const hashedPassword = await bcrypt.hash(newPassword, SALT_ROUNDS);
        
        await connection.execute('UPDATE users SET password = ? WHERE id = ?', [hashedPassword, user.id]);
        
        connection.release();
        
        res.json({
            success: true,
            message: `Пароль для пользователя ${username} успешно сброшен`,
            user: {
                id: user.id,
                username: user.username,
                role: user.role
            }
        });
        
    } catch (error) {
        console.error('Ошибка сброса пароля:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Ошибка: ' + error.message 
        });
    }
});

// ============ ЗАПУСК СЕРВЕРА ============

async function startServer() {
    try {
        console.clear();
        console.log('='.repeat(70));
        console.log('🏭 КОНФИГУРАТОР ЩИТОВОГО ОБОРУДОВАНИЯ');
        console.log('📋 АО "Электрощит-Самара"');
        console.log('='.repeat(70));
        
        currentPort = await findFreePort(3001);
        console.log(`🔍 Найден свободный порт: ${currentPort}`);
        
        console.log('\n🔄 Подключение к базе данных...');
        await connectToMySQL();
        
        app.listen(currentPort, () => {
            console.log('\n' + '='.repeat(70));
            console.log(`🚀 СЕРВЕР ЗАПУЩЕН НА ПОРТУ: ${currentPort}`);
            console.log('='.repeat(70));
            console.log(`🌐 ГЛАВНАЯ:        http://localhost:${currentPort}`);
            console.log(`📊 АДМИН-ПАНЕЛЬ:   http://localhost:${currentPort}/admin.html`);
            console.log(`📦 МОИ ЗАКАЗЫ:     http://localhost:${currentPort}/orders.html`);
            console.log('='.repeat(70));
            console.log('🔑 ТЕСТОВЫЕ АККАУНТЫ:');
            console.log('   admin    / admin123    (администратор)');
            console.log('   manager  / manager123  (менеджер)');
            console.log('   user     / user123     (пользователь)');
            console.log('='.repeat(70));
            console.log('📋 ДОСТУПНЫЕ API:');
            console.log('   GET    /api/categories        - список категорий');
            console.log('   GET    /api/categories/:id    - получить категорию');
            console.log('   GET    /api/components        - список компонентов');
            console.log('   GET    /api/components/:id    - получить компонент');
            console.log('   GET    /api/orders            - список заказов');
            console.log('   GET    /api/orders/:id        - получить заказ');
            console.log('   PUT    /api/orders/:id/status - обновить статус (ИСПРАВЛЕНО)');
            console.log('='.repeat(70));
        });
        
    } catch (error) {
        console.error('❌ Ошибка запуска сервера:', error);
        process.exit(1);
    }
}

process.on('SIGINT', () => {
    console.log('\n\n🛑 Остановка сервера...');
    if (pool && typeof pool.end === 'function') {
        pool.end();
    }
    process.exit(0);
});

startServer();