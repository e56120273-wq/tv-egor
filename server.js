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
// ВХОД ПО ЦЕНТРУ (НИК -> ПАРОЛЬ) + ЧИСТЫЙ ЧАТ С ФИЛЬТРОМ МАТА
app.use(express.json());
const stvUsers = {};
let stvChatMessages = [
  { user: 'СТВ Бот', text: 'Добро пожаловать в прямой эфир СТВ! 🎬', time: 'Сейчас' }
];

function hasBadWords(str) {
  const clean = str.toLowerCase()
    .replace(/0/g, 'о').replace(/3/g, 'з').replace(/4/g, 'ч').replace(/6/g, 'б')
    .replace(/[^а-яёa-z]/g, '');
  const forbiddenPatterns = [
    'лох', 'лошар', 'дурак', 'дебил', 'даун', 'тупой', 'идиот', 'сук', 'бля', 'хуй', 'хуе', 'хуя',
    'пизд', 'еба', 'ебл', 'ёб', 'ебн', 'мудак', 'гандон', 'пидор', 'пидар', 'шлюх', 'твар', 'мраз',
    'хер', 'залуп', 'соси', 'отсос', 'чмо', 'урод', 'долбоеб', 'долбоёб', 'нахуй', 'похуй'
  ];
  return forbiddenPatterns.some(word => clean.includes(word));
}

app.post('/api/auth', (req, res) => {
  const nick = String(req.body?.nick || '').trim().slice(0, 18);
  const pass = String(req.body?.pass || '').trim().slice(0, 30);

  if (nick.length < 2) return res.status(400).json({ error: 'Ник слишком короткий!' });
  if (hasBadWords(nick)) return res.status(400).json({ error: 'Запрещённый ник! Выберите нормальное имя.' });
  if (pass.length < 4) return res.status(400).json({ error: 'Пароль должен быть от 4 символов!' });

  const key = nick.toLowerCase();
  if (stvUsers[key]) {
    if (stvUsers[key] !== pass) {
      return res.status(403).json({ error: 'Неверный пароль! Этот ник уже занят другим человеком.' });
    }
  } else {
    stvUsers[key] = pass;
  }

  res.json({ ok: true, nick });
});

app.get('/api/chat', (req, res) => {
  res.json(stvChatMessages);
});

app.post('/api/chat', (req, res) => {
  const user = String(req.body?.user || '').trim().slice(0, 18);
  const pass = String(req.body?.pass || '').trim();
  const text = String(req.body?.text || '').trim().slice(0, 600);

  if (!user || stvUsers[user.toLowerCase()] !== pass) {
    return res.status(403).json({ error: 'Ошибка доступа! Войдите заново.' });
  }
  if (!text) return res.status(400).json({ error: 'Пустое сообщение' });
  if (hasBadWords(text)) return res.status(400).json({ error: 'Мат и оскорбления в чате СТВ запрещены!' });

  const now = new Date();
  const time = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kiev' });
  stvChatMessages.push({ user, text, time });
  if (stvChatMessages.length > 50) stvChatMessages.shift();

  res.json({ ok: true });
});
