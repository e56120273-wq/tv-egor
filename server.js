const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingTimeout: 60000, pingInterval: 25000 });

const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage, limits: { fileSize: 1000 * 1024 * 1024 } });

app.use('/uploads', express.static(uploadDir, { acceptRanges: true, maxAge: 0 }));
app.use(express.static(__dirname));

let channelsState = {};
function resetAllChannels() {
    for (let i = 1; i <= 50; i++) {
        channelsState[i] = { status: 'afk', videoUrl: '', channelName: `Канал ${i}`, startTime: 0, techStartTime: 0 };
    }
}
resetAllChannels();

let usersDb = {};
const ADMINS = {
    "Єгор Windows": "19221991",
    "Проверка Канала-Подержка": "666"
};

app.post('/upload', upload.single('video'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Файл не выбран' });
    res.json({ videoUrl: '/uploads/' + req.file.filename });
});

io.on('connection', (socket) => {
    socket.emit('init_state', { channelsState, usersDb });

    socket.on('user_login', ({ nick, pass }) => {
        const isAdmin = Boolean(ADMINS[nick] && ADMINS[nick] === pass);
        socket.nick = nick;
        socket.isAdmin = isAdmin;
        usersDb[nick] = { online: true, isCreator: isAdmin };
        io.emit('users_update', usersDb);
    });

    socket.on('update_channel', ({ channelNum, data }) => {
        if (!socket.isAdmin) return;
        channelsState[channelNum] = data;
        io.emit('channel_updated', { channelNum, data });
    });

    socket.on('reboot_all_channels', () => {
        if (!socket.isAdmin) return;
        resetAllChannels();
        io.emit('all_channels_rebooted', channelsState);
    });

    socket.on('disconnect', () => {
        if (socket.nick && usersDb[socket.nick]) {
            usersDb[socket.nick].online = false;
            io.emit('users_update', usersDb);
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`Сервер запущен на порту ${PORT}`));
app.get('/api/weather', (req, res) => {
  const https = require('https');
  const host = ['https://', 'api.', 'open-meteo.com', '/v1/forecast'].join('');
  const url = host + '?latitude=49.99&longitude=36.23&current_weather=true&daily=weathercode,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=3';

  https.get(url, (apiRes) => {
    let rawData = '';
    apiRes.on('data', (chunk) => { rawData += chunk; });
    apiRes.on('end', () => {
      try {
        res.json(JSON.parse(rawData));
      } catch (e) {
        res.status(500).json({ error: 'Ошибка данных' });
      }
    });
  }).on('error', (err) => {
    res.status(500).json({ error: err.message });
  });
});
// ПРОСТОЙ ЧАТ СТВ БЕЗ ПАРОЛЕЙ + БЕЗОПАСНЫЙ ФИЛЬТР МАТА
(() => {
  app.use(express.json());
  const msgs = [
    { user: 'СТВ Бот', text: 'Добро пожаловать в эфир СТВ! 👋', time: 'Сейчас' }
  ];

  const badWordsRegex = /(бля|хуй|пизд|еба|ёба|сук|наху|пидор|гандон|шлюх|мудак|дебил|лох)/gi;

  app.get('/api/simple-chat', (req, res) => res.json(msgs));

  app.post('/api/simple-chat', (req, res) => {
    const rawUser = String(req.body?.user || '').trim().slice(0, 15);
    const rawText = String(req.body?.text || '').trim().slice(0, 600);
    if (!rawUser || !rawText) return res.status(400).json({ error: 'Заполните поля' });

    const user = rawUser.replace(badWordsRegex, '***');
    const text = rawText.replace(badWordsRegex, '***');

    const time = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kiev' });
    msgs.push({ user, text, time });
    if (msgs.length > 50) msgs.shift();
    res.json({ ok: true });
  });
})();
