const { 
    makeWASocket, 
    useMultiFileAuthState, 
    DisconnectReason, 
    fetchLatestBaileysVersion, 
    downloadContentFromMessage 
} = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const pino = require('pino');
const fetch = require('node-fetch');
const axios = require('axios');
const readline = require('readline');
const fs = require('fs');
const ffmpeg = require('fluent-ffmpeg');
const path = require('path');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const question = (text) => new Promise((resolve) => rl.question(text, resolve));

// Inisialisasi Database Sederhana di Memori agar Game tidak Error
global.db = {
    data: {
        users: {}
    }
};

// Fungsi pembantu pengecekan user database (Sudah di-clean dari karakter aneh)
function checkUserDb(senderNumber) {
    if (!global.db.data.users[senderNumber]) {
        global.db.data.users[senderNumber] = {
            exp: 1000,
            money: 5000,
            suit: 0,
            win: 0
        };
    }
}

// Fungsi pembantu download media dari WhatsApp
async function downloadMedia(message, messageType) {
    const stream = await downloadContentFromMessage(message, messageType);
    let buffer = Buffer.from([]);
    for await (const chunk of stream) {
        buffer = Buffer.concat([buffer, chunk]);
    }
    return buffer;
}

// Fungsi konversi media/buffer gambar ke format WebP Stiker yang valid (Anti Blank)
function convertToSticker(buffer, isVideo = false) {
    return new Promise((resolve, reject) => {
        const inputPath = path.join(__dirname, `temp_input_${Date.now()}`);
        const outputPath = path.join(__dirname, `temp_output_${Date.now()}.webp`);
        
        fs.writeFileSync(inputPath, buffer);
        
        let ff = ffmpeg(inputPath);
        if (isVideo) {
            ff.outputOptions([
                '-vcodec', 'libwebp',
                '-vf', "scale='min(512,iw)':'min(512,ih)':force_original_aspect_ratio=decrease,fps=15,pad=512:512:(512-iw)/2:(512-ih)/2:color=white@0,split[a][b];[a]palettegen=reserve_transparent=on:transparency_color=ffffff[p];[b][p]paletteuse",
                '-loop', '0',
                '-ss', '00:00:00',
                '-t', '00:00:06',
                '-preset', 'default',
                '-an',
                '-vsync', '0'
            ]);
        } else {
            ff.outputOptions([
                '-vcodec', 'libwebp',
                '-vf', "scale='min(512,iw)':'min(512,ih)':force_original_aspect_ratio=decrease,pad=512:512:(512-iw)/2:(512-ih)/2:color=white@0"
            ]);
        }

        ff.toFormat('webp')
          .save(outputPath)
          .on('end', () => {
              const webpBuffer = fs.readFileSync(outputPath);
              fs.unlinkSync(inputPath);
              fs.unlinkSync(outputPath);
              resolve(webpBuffer);
          })
          .on('error', (err) => {
              if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
              if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
              reject(err);
          });
    });
}

// Integrasi API Scraper Instagram Downloader
async function igdl(url) {
    let data = JSON.stringify({ url, type: 'video' });
    const res = await axios.post('https://vdraw.ai/api/v1/instagram/ins-info', data, {
        headers: { 'Content-Type': 'application/json' },
    });
    return res.data?.data;
}

// Integrasi API Scraper TikTok Downloader
async function searchTikTok(query) {
    const { data } = await axios.get('https://tikwm.com/api/feed/search', {
        params: { keywords: query, count: 1 },
        timeout: 20000
    });
    if (!data || data.code !== 0 || !data.data?.videos?.length) throw 'Hasil tidak ditemukan';
    const v = data.data.videos[0];
    return `https://www.tiktok.com/@${v.author.unique_id}/video/${v.video_id}`;
}

async function getTikTok(url) {
    const { data } = await axios.get('https://tikwm.com/api/', {
        params: { url, hd: 1 },
        timeout: 20000
    });
    if (!data || data.code !== 0) throw 'Gagal mengambil data TikTok';
    return data.data;
}

function formatNumber(num = 0) { return num.toLocaleString(); }
function formatDuration(sec = 0) {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = Math.floor(sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
}
function pickRandom(list) { return list[Math.floor(Math.random() * list.length)]; }

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false
    });

    sock.suit = sock.suit || {};

    if (!sock.authState.creds.registered) {
        console.clear();
        console.log("\x1b[36m%s\x1b[0m", "  _  _ _  _    ___ _  _ ___  ____ ____ ");
        console.log("\x1b[36m%s\x1b[0m", "  |_/   \\/  __  |  \\_/  |__] |___ |__/ ");
        console.log("\x1b[34m%s\x1b[0m", "  /__ _ /       |   |   |__] |___ |  \\ ");
        console.log("\x1b[33m%s\x1b[0m", "=======================================");
        console.log("\x1b[32m%s\x1b[0m", " 🌐 TikTok    : @zyyzall");
        console.log("\x1b[32m%s\x1b[0m", " 📸 Instagram : @abcdeezall");
        console.log("\x1b[33m%s\x1b[0m", "=======================================");
        console.log("");
        
        const phoneNumber = await question('\x1b[37m[?] Masukkan Nomor WhatsApp Bot Anda (Contoh: 62812345678): \x1b[0m');
        const code = await sock.requestPairingCode(phoneNumber.trim());
        
        console.log("\x1b[33m%s\x1b[0m", "\n----------------------------------------");
        console.log(` \x1b[42m\x1b[30m KODE PAIRING ANDA :  ${code}  \x1b[0m`);
        console.log("\x1b[33m%s\x1b[0m", "----------------------------------------");
        console.log("\x1b[36m%s\x1b[0m", "[i] Buka WA -> Perangkat Tertaut -> Tautkan dengan Kode.\n");
    }

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === 'close') {
            const shouldReconnect = (lastDisconnect.error instanceof Boom)?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log('[-] Koneksi terputus. Menghubungkan ulang...', shouldReconnect);
            if (shouldReconnect) startBot();
        } else if (connection === 'open') {
            console.clear();
            console.log("\x1b[32m%s\x1b[0m", "===============================================");
            console.log("\x1b[32m%s\x1b[0m", "   ⚡ BOT ZYY-CYBER BERHASIL TERHUBUNG! ⚡     ");
            console.log("\x1b[32m%s\x1b[0m", "===============================================");
            console.log("[i] Ketik .menu di WhatsApp untuk melihat daftar fitur.");
        }
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;
        const m = messages[0];
        if (!m.message) return;

        const from = m.key.remoteJid;
        
        // --- PROSES NORMALISASI ID PENGIRIM (ANTI-DEVICES BUG FIX) ---
        const rawSender = m.key.participant || m.key.remoteJid;
        const sender = rawSender.split(':')[0].split('@')[0]; // Menghasilkan string angka murni "6283171413750"
        
        const msgType = Object.keys(m.message)[0];
        const msgContent = m.message[msgType];

        checkUserDb(sender);

        let body = '';
        if (msgType === 'conversation') {
            body = m.message.conversation;
        } else if (msgType === 'extendedTextMessage') {
            body = m.message.extendedTextMessage.text;
        } else if (msgType === 'imageMessage' || msgType === 'videoMessage') {
            body = msgContent.caption;
        }

        // ==========================================================
        // HANDLER BEFORE: INTERAKSI GAME SUIT PVP
        // ==========================================================
        if (body && !m.key.fromMe) {
            let room = Object.values(sock.suit).find(room => room.id && room.status && [room.p.split('@')[0], room.p2.split('@')[0]].includes(sender));
            if (room) {
                let win = '';
                let tie = false;
                let isGroup = from.endsWith('@g.us');

                const pClean = room.p.split('@')[0];
                const p2Clean = room.p2.split('@')[0];

                if (sender === p2Clean && /^(acc(ept)?|terima|gas|oke?|tolak|gamau|nanti|ga(k.)?bisa)/i.test(body) && isGroup && room.status === 'wait') {
                    if (/^(tolak|gamau|nanti|ga(k.)?bisa)/i.test(body)) {
                        await sock.sendMessage(from, { text: `@${p2Clean} menolak suit, suit dibatalkan` }, { quoted: m });
                        clearTimeout(room.waktu);
                        delete sock.suit[room.id];
                        return;
                    }
                    room.status = 'play';
                    room.asal = from;
                    clearTimeout(room.waktu);

                    await sock.sendMessage(from, {
                        text: `Suit telah dikirimkan ke private chat\n@${pClean} dan \n@${p2Clean}\n\nSilahkan pilih opsi Anda di chat pribadi masing-masing!\nklik: wa.me/${sock.user.id.split(':')[0]}`,
                        mentions: [room.p, room.p2]
                    }, { quoted: m });

                    const instruksiSuit = `*[ S U I T   P V P ]*\n\n• Menang: +${room.poin} XP\n• Kalah: ${room.poin_lose} XP\n\nSilahkan ketik pilihan Anda di bawah ini:\n👉 *GUNTING*\n👉 *BATU*\n👉 *KERTAS*`;
                    await sock.sendMessage(room.p, { text: instruksiSuit });
                    await sock.sendMessage(room.p2, { text: instruksiSuit });

                    room.waktu_milih = setTimeout(async () => {
                        if (!room.pilih && !room.pilih2) {
                            await sock.sendMessage(room.asal, { text: `Kedua pemain tidak memilih nilai, game suit otomatis dibatalkan.` });
                        } else if (!room.pilih || !room.pilih2) {
                            win = !room.pilih ? room.p2 : room.p;
                            let lose = win === room.p ? room.p2 : room.p;
                            await sock.sendMessage(room.asal, { text: `@${(room.pilih ? p2Clean : pClean)} tidak memilih opsi dalam batas waktu, game berakhir.` });
                            
                            const wClean = win.split('@')[0];
                            const lClean = lose.split('@')[0];
                            checkUserDb(wClean); checkUserDb(lClean);
                            global.db.data.users[wClean].exp += room.poin;
                            global.db.data.users[lClean].exp += room.poin_lose;
                        }
                        delete sock.suit[room.id];
                    }, room.timeout);
                }

                let jwb = sender === pClean;
                let jwb2 = sender === p2Clean;
                let reg = /^(gunting|batu|kertas)/i;

                if (jwb && reg.test(body) && !room.pilih && !isGroup) {
                    room.pilih = reg.exec(body.toLowerCase())[0];
                    room.text = body;
                    await sock.sendMessage(room.p, { text: `Kamu telah memilih *${body}* ${!room.pilih2 ? '\n\n_Menunggu lawan memilih..._' : ''}` });
                    if (!room.pilih2) await sock.sendMessage(room.p2, { text: `_Lawan sudah memilih!_\nSekarang giliran kamu untuk mengetik pilihan.` });
                }
                if (jwb2 && reg.test(body) && !room.pilih2 && !isGroup) {
                    room.pilih2 = reg.exec(body.toLowerCase())[0];
                    room.text2 = body;
                    await sock.sendMessage(room.p2, { text: `Kamu telah memilih *${body}* ${!room.pilih ? '\n\n_Menunggu lawan memilih..._' : ''}` });
                    if (!room.pilih) await sock.sendMessage(room.p, { text: `_Lawan sudah memilih!_\nSekarang giliran kamu untuk mengetik pilihan.` });
                }

                if (room.pilih && room.pilih2) {
                    clearTimeout(room.waktu_milih);
                    let g = /gunting/i, b = /batu/i, k = /kertas/i;
                    let stage = room.pilih, stage2 = room.pilih2;

                    if (b.test(stage) && g.test(stage2)) win = room.p;
                    else if (b.test(stage) && k.test(stage2)) win = room.p2;
                    else if (g.test(stage) && k.test(stage2)) win = room.p;
                    else if (g.test(stage) && b.test(stage2)) win = room.p2;
                    else if (k.test(stage) && b.test(stage2)) win = room.p;
                    else if (k.test(stage) && g.test(stage2)) win = room.p2;
                    else if (stage === stage2) tie = true;

                    let hasilTeks = `*═ [ HASIL SUIT PvP ] ═*\n\n`;
                    if (tie) hasilTeks += `➔ HASIL: *SERI / TIE* 🤝\n\n`;
                    
                    hasilTeks += `@${pClean} (${room.text}) ${tie ? '' : room.p === win ? '👉 *MENANG* 🥳\n_+500 XP_' : '👉 *KALAH* 🥶\n_-100 XP_'}\n`;
                    hasilTeks += `@${p2Clean} (${room.text2}) ${tie ? '' : room.p2 === win ? '👉 *MENANG* 🥳\n_+500 XP_' : '👉 *KALAH* 🥶\n_-100 XP_'}`;

                    await sock.sendMessage(room.asal, { text: hasilTeks.trim(), mentions: [room.p, room.p2] });
                    
                    if (!tie) {
                        let lose = win === room.p ? room.p2 : room.p;
                        const wClean = win.split('@')[0];
                        const lClean = lose.split('@')[0];
                        checkUserDb(wClean); checkUserDb(lClean);
                        global.db.data.users[wClean].exp += room.poin;
                        global.db.data.users[lClean].exp += room.poin_lose;
                        global.db.data.users[wClean].win += 1;
                    }
                    delete sock.suit[room.id];
                }
            }
        }

        if (!body) return;

        const prefix = /^[./!#]/gi.test(body) ? body.match(/^[./!#]/gi)[0] : '#';
        const isCmd = body.startsWith(prefix);
        const command = isCmd ? body.slice(prefix.length).trim().split(/ +/).shift().toLowerCase() : '';
        const args = body.trim().split(/ +/).slice(1);
        const text = args.join(' ');

        const quoted = msgType === 'extendedTextMessage' && m.message.extendedTextMessage.contextInfo ? m.message.extendedTextMessage.contextInfo : null;
        const quotedText = quoted && quoted.quotedMessage ? (quoted.quotedMessage.conversation || quoted.quotedMessage.extendedTextMessage?.text) : null;

        const react = async (emoji) => {
            await sock.sendMessage(from, { react: { text: emoji, key: m.key } });
        };

        if (isCmd) {
            console.log(`\x1b[35m🔥 [COMMAND]\x1b[0m User: \x1b[33m${sender}\x1b[0m | Executed: \x1b[36m${prefix}${command}\x1b[0m`);
        }

        switch (command) {
            case 'menu':
            case 'help': {
                await react('👋');
                const hari = new Date().toLocaleDateString('id-ID', { weekday: 'long' });
                const tanggal = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
                const waktu = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB';

                let menuText = `*RIJAL CYBER⚡*\n\n`
                menuText += `┌ 📅 *INFO SYSTEM*\n`
                menuText += `│ • *Owner:* ZYY-CYBER\n`
                menuText += `│ • *Hari:* ${hari}\n`
                menuText += `│ • *Tanggal:* ${tanggal}\n`
                menuText += `│ • *Waktu:* ${waktu}\n`
                menuText += `└ • *Prefix:* [ ${prefix} ]\n\n`
                
                menuText += `┌ 🎨 *STICKER MENU*\n`
                menuText += `│ • *${prefix}s* / *${prefix}sticker* (Reply media)\n`
                menuText += `│ • *${prefix}brat <teks>*\n`
                menuText += `│ • *${prefix}brathd <teks>*\n`
                menuText += `└─────────────────────\n\n`

                menuText += `┌ 📥 *DOWNLOADER MENU*\n`
                menuText += `│ • *${prefix}ig* / *${prefix}igdl* <link instagram>\n`
                menuText += `│ • *${prefix}tiktok* / *${prefix}tt* <link / query>\n`
                menuText += `└─────────────────────\n\n`

                menuText += `┌ 🎮 *GAME MENU*\n`
                menuText += `│ • *${prefix}suitpvp* @tag-target\n`
                menuText += `│ • *${prefix}slot* <jumlah taruhan>\n`
                menuText += `└─────────────────────\n\n`
                
                menuText += `┌ 📱 *SOSIAL MEDIA*\n`
                menuText += `│ • *TikTok:* @zyyzall\n`
                menuText += `│ • *Instagram:* @abcdeezall\n`
                menuText += `│ • *Saluran WA:* https://whatsapp.com/channel/0029Vb8F5QwLCoWyFrBbFz0v\n`
                menuText += `└─────────────────────\n\n`
                
                menuText += `_💡 Petunjuk: Balas foto/video dengan mengetik .s untuk diubah menjadi stiker._`

                await sock.sendMessage(from, { 
                    image: { url: 'https://files.catbox.moe/4mfccw.jpeg' },
                    caption: menuText
                }, { quoted: m });
                break;
            }

            case 'ig':
            case 'igdl':
            case 'instagramdl': {
                const input = quotedText ? quotedText : text;
                const regex = /(https?:\/\/(?:www\.)?instagram\.com\/(p|reel)\/[a-zA-Z0-9_-]+\/?)/;
                const parseUrl = input.match(regex)?.[0];

                if (!parseUrl) {
                    return sock.sendMessage(from, { text: `# Cara Penggunaan\n\n> Masukkan URL Instagram\n\n# Contoh:\n> *${prefix + command} https://www.instagram.com/p/xxxxx*` }, { quoted: m });
                }

                try {
                    await react('🕒');
                    const res = await igdl(parseUrl);
                    if (!res || res.error) return sock.sendMessage(from, { text: 'Gagal mengambil konten dari Instagram~' }, { quoted: m });

                    const result = res.info;
                    if (res.media_type === 'photo') {
                        for (let item of result) {
                            await sock.sendMessage(from, { image: { url: item.url }, caption: 'kyah' }, { quoted: m });
                        }
                    } else {
                        await sock.sendMessage(from, { video: { url: result[0].url }, caption: 'kyah' }, { quoted: m });
                    }
                    await react('✅');
                } catch (err) {
                    console.error(err);
                    await react('❌');
                    sock.sendMessage(from, { text: 'Ada error waktu mengambil media IG-nya~' }, { quoted: m });
                }
                break;
            }

            case 'tt':
            case 'tiktok':
            case 'ttsearch': {
                const input = quotedText ? quotedText : text;
                if (!input) return sock.sendMessage(from, { text: `Contoh:\n${prefix + command} https://vt.tiktok.com/xxxx\n${prefix + command} elaina edit` }, { quoted: m });
                
                try {
                    await react('✨');
                    let url = input;
                    if (!/^https?:\/\//i.test(input)) {
                        url = await searchTikTok(input);
                    }

                    const res = await getTikTok(url);
                    const title = res.title || '-';
                    const uploader = res.author?.nickname || res.author?.unique_id || '-';
                    const duration = formatDuration(res.duration);
                    const views = formatNumber(res.play_count || res.play || res.views || 0);

                    const caption = `# *TIKTOK VIDEO*\n\n> *Judul*: ${title}\n> *Uploader*: ${uploader}\n> *Durasi*: ${duration}\n> *Views*: ${views}`.trim();

                    if (Array.isArray(res.images) && res.images.length > 0) {
                        let total = res.images.length;
                        let index = 1;
                        for (const img of res.images) {
                            await sock.sendMessage(from, { image: { url: img }, caption: `${caption}\n\n> *Slide*: ${index} / ${total}` }, { quoted: m });
                            index++;
                        }
                    } else if (res.play) {
                        await sock.sendMessage(from, { video: { url: res.play }, caption }, { quoted: m });
                    }

                    if (res.music) {
                        await sock.sendMessage(from, { audio: { url: res.music }, mimetype: 'audio/mpeg' }, { quoted: m });
                    }
                    await react('✅');
                } catch (e) {
                    await react('❌');
                    sock.sendMessage(from, { text: String(e) }, { quoted: m });
                }
                break;
            }

            case 'slot':
            case 'slots':
            case 'jackpot': {
                let user = global.db.data.users[sender];
                if (args.length < 1 || isNaN(args[0]) || args[0] <= 0) {
                    return sock.sendMessage(from, { text: `Gunakan format *${prefix}${command} [jumlah]*, nominal wajib angka positif.` }, { quoted: m });
                }

                let count = parseInt(args[0]);
                if (user.money < count) return sock.sendMessage(from, { text: 'Uang kamu tidak cukup untuk melakukan taruhan.' }, { quoted: m });

                try {
                    let symbols = ['🍊', '🍇', '🍉', '🍌', '🍍'];
                    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

                    let initialMessage = await sock.sendMessage(from, { text: '*🎰 VIRTUAL SLOTS 🎰*\n\nMemulai permainan... Tunggu sebentar!' }, { quoted: m });

                    for (let i = 0; i < 5; i++) {
                        let randomText = symbols.map(() => pickRandom(symbols)).join('|');
                        await sleep(1000);
                        await sock.sendMessage(from, { text: `*🎰 VIRTUAL SLOTS 🎰*\n\nStatus: [ ${randomText} ]`, edit: initialMessage.key });
                    }

                    await sleep(1000);
                    let spins = Array.from({ length: 9 }, () => pickRandom(symbols));
                    user.money -= count;

                    let resultMessage = `*🎰 VIRTUAL SLOTS 🎰*\n\n${spins.slice(0, 3).join('|')}\n${spins.slice(3, 6).join('|')} <<==\n${spins.slice(6).join('|')}`;
                    let winMessage;
                    let reward = 0;

                    if (new Set(spins).size === 1) {
                        winMessage = 'BIG JACKPOT 🥳🥳';
                        reward = count * 4;
                    } else if (spins[3] === spins[4] && spins[4] === spins[5]) {
                        winMessage = 'JACKPOT 🥳';
                        reward = count * 2;
                    } else if ((spins[0] === spins[1] && spins[1] === spins[2]) || (spins[6] === spins[7] && spins[7] === spins[8])) {
                        winMessage = 'DIKIT LAGI!! 😮';
                    } else {
                        winMessage = 'YOU LOSE 🥶';
                    }

                    user.money += reward;
                    resultMessage += `\n\n*${winMessage}* ${reward > 0 ? `+${reward}` : `-${count}`}\nSaldo Anda: ${user.money}`;

                    await sock.sendMessage(from, { text: resultMessage, edit: initialMessage.key });
                } catch (e) {
                    console.error(e);
                    sock.sendMessage(from, { text: 'Terjadi kesalahan sistem slot.' }, { quoted: m });
                }
                break;
            }

            case 'suitpvp':
            case 'suit': {
                let isGroup = from.endsWith('@g.us');
                if (!isGroup) return sock.sendMessage(from, { text: 'Fitur game ini hanya bisa dimainkan di dalam grup!' }, { quoted: m });

                let who = m.mentionedJid && m.mentionedJid[0] ? m.mentionedJid[0] : null;
                if (!who) return sock.sendMessage(from, { text: `Siapa yang ingin kamu tantang?\nTag orangnya! Contoh: ${prefix}suitpvp @taguser` }, { quoted: m });

                if (Object.values(sock.suit).find(room => room.id.startsWith("suit") && [room.p.split('@')[0], room.p2.split('@')[0]].includes(sender))) {
                    return sock.sendMessage(from, { text: "Selesaikan sesi pertarungan suit Anda sebelumnya terlebih dahulu!" }, { quoted: m });
                }
                if (Object.values(sock.suit).find(room => room.id.startsWith("suit") && [room.p.split('@')[0], room.p2.split('@')[0]].includes(who.split('@')[0]))) {
                    return sock.sendMessage(from, { text: "Orang yang Anda tantang sedang sibuk bermain dengan orang lain." }, { quoted: m });
                }

                let id = "suit_" + (new Date() * 1);
                let caption = `_*SUIT PvP*_\n\n@${sender} menantang @${who.split('@')[0]} untuk bermain game suit.\n\nSilahkan @${who.split('@')[0]} tanggapi tantangan ini.`;
                let footer = `\n\nKetik *terima* / *gas* untuk memulai suit\nKetik *tolak* / *gamau* untuk membatalkan game.`;

                sock.suit[id] = {
                    chat: await sock.sendMessage(from, { text: caption + footer, mentions: [rawSender, who] }, { quoted: m }),
                    id,
                    p: rawSender,
                    p2: who,
                    status: "wait",
                    waktu: setTimeout(async () => {
                        if (sock.suit[id]) await sock.sendMessage(from, { text: `_Waktu konfirmasi suit habis, game otomatis dibatalkan._` });
                        delete sock.suit[id];
                    }, 60000),
                    poin: 500,
                    poin_lose: -100,
                    timeout: 60000
                };
                break;
            }

            case 'brat': {
                let shortcut = quotedText ? quotedText : text;
                if (!shortcut) return sock.sendMessage(from, { text: `Contoh penggunaan: ${prefix}brat halo` }, { quoted: m });

                try {
                    await react('🕒');
                    const responseUrl = `https://aqul-brat.hf.space?text=${encodeURIComponent(shortcut)}`;
                    const res = await fetch(responseUrl);
                    const rawBuffer = await res.buffer();
                    
                    const stickerBuffer = await convertToSticker(rawBuffer, false);
                    await sock.sendMessage(from, { sticker: stickerBuffer }, { quoted: m });
                    await react('✅');
                } catch (e) {
                    await react('❌');
                    console.error(e);
                }
                break;
            }

            case 'brathd': {
                let shortcut = quotedText ? quotedText : text;
                if (!shortcut) return sock.sendMessage(from, { text: `Contoh penggunaan: ${prefix}brathd halo` }, { quoted: m });

                try {
                    await react('🕒');
                    const responseUrl = `https://api-faa.my.id/faa/brathd?text=${encodeURIComponent(shortcut)}`;
                    const res = await fetch(responseUrl);
                    const rawBuffer = await res.buffer();
                    
                    const stickerBuffer = await convertToSticker(rawBuffer, false);
                    await sock.sendMessage(from, { sticker: stickerBuffer }, { quoted: m });
                    await react('✅');
                } catch (e) {
                    await react('❌');
                    console.error(e);
                }
                break;
            }

            case 's':
            case 'stiker':
            case 'sticker': {
                let isMedia = /image|video/.test(msgType);
                let isQuotedMedia = quoted && quoted.quotedMessage && /imageMessage|videoMessage/.test(Object.keys(quoted.quotedMessage)[0]);

                if (isMedia || isQuotedMedia) {
                    try {
                        await react('🕒');
                        let targetMessage = isMedia ? m.message : quoted.quotedMessage;
                        let targetType = isMedia ? msgType : Object.keys(quoted.quotedMessage)[0];
                        let mediaMessage = targetMessage[targetType];

                        if (targetType === 'videoMessage' && (mediaMessage.seconds > 10)) {
                            return sock.sendMessage(from, { text: 'Durasi video terlalu panjang! Maksimal 10 detik.' }, { quoted: m });
                        }

                        let rawBuffer = await downloadMedia(mediaMessage, targetType.replace('Message', ''));
                        let isVideo = targetType === 'videoMessage';
                        
                        const stickerBuffer = await convertToSticker(rawBuffer, isVideo);
                        await sock.sendMessage(from, { sticker: stickerBuffer }, { quoted: m });
                        await react('✅');
                    } catch (e) {
                        await react('❌');
                        console.error(e);
                    }
                } else {
                    sock.sendMessage(from, { text: `Kirim atau balas foto/video dengan mengetik *${prefix}s*` }, { quoted: m });
                }
                break;
            }
        }
    });
}

startBot();
