import longPocketsLogo from './long-pockets-logo.jpg';
import dirtyPopLogo from './dirty-pop-logo.jpg';
import cultFictionLogo from './cult-fiction-logo.jpg';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import './App.css';
import Calendar from 'react-calendar';
import 'react-calendar/dist/Calendar.css';
import {
  collection,
  addDoc,
  onSnapshot,
  query,
  orderBy,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  where,
  arrayUnion
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  deleteUser,
  signOut,
  onAuthStateChanged
} from 'firebase/auth';
import { db, storage, auth } from './firebaseConfig';
import { requestNotificationPermission } from './firebaseMessaging';

const BANDS = [
  { id: 'dirty-pop', name: 'Dirty Pop', shortName: 'DP', accent: '#e91e63', logo: dirtyPopLogo },
  { id: 'cult-fiction', name: 'Cult Fiction', shortName: 'CF', accent: '#00bcd4', logo: cultFictionLogo },
  { id: 'long-pockets', name: 'Long Pockets', shortName: 'LP', accent: '#ff9800', logo: longPocketsLogo }
];

const CULT_PRESET_SONGS = [
  { title: 'She Sells Sanctuary', artist: 'The Cult', durationSec: 263 },
  { title: 'Love Removal Machine', artist: 'The Cult', durationSec: 257 },
  { title: 'Fire Woman', artist: 'The Cult', durationSec: 311 },
  { title: 'Rain', artist: 'The Cult', durationSec: 237 },
  { title: 'Wild Flower', artist: 'The Cult', durationSec: 217 },
  { title: "Lil' Devil", artist: 'The Cult', durationSec: 164 },
  { title: 'Sweet Soul Sister', artist: 'The Cult', durationSec: 308 },
  { title: 'Edie (Ciao Baby)', artist: 'The Cult', durationSec: 286 },
  { title: 'Sun King', artist: 'The Cult', durationSec: 369 },
  { title: 'Spiritwalker', artist: 'The Cult', durationSec: 219 },
  { title: 'Revolution', artist: 'The Cult', durationSec: 320 },
  { title: 'Phoenix', artist: 'The Cult', durationSec: 306 },
  { title: 'Peace Dog', artist: 'The Cult', durationSec: 214 },
  { title: 'Electric Ocean', artist: 'The Cult', durationSec: 169 },
  { title: 'Aphrodisiac Jacket', artist: 'The Cult', durationSec: 251 },
  { title: 'Soul Asylum', artist: 'The Cult', durationSec: 446 },
  { title: 'Heart of Soul', artist: 'The Cult', durationSec: 355 },
  { title: 'Wild Hearted Son', artist: 'The Cult', durationSec: 341 },
  { title: 'Rise', artist: 'The Cult', durationSec: 219 },
  { title: 'Painted On My Heart', artist: 'The Cult', durationSec: 268 }
];

// --- CHORD TRANSPOSITION, CONVERSION & CHORDPRO RENDERING HELPERS ---
const SHARP_SCALE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_SCALE = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE_TO_INDEX = {
  C: 0, 'B#': 0,
  'C#': 1, Db: 1,
  D: 2,
  'D#': 3, Eb: 3,
  E: 4, Fb: 4,
  F: 5, 'E#': 5,
  'F#': 6, Gb: 6,
  G: 7,
  'G#': 8, Ab: 8,
  A: 9,
  'A#': 10, Bb: 10,
  B: 11, Cb: 11
};

const CHORD_TOKEN_REGEX = /^(?:[A-G][#b]?(?:m|min|maj|dim|aug|sus|add)?[0-9]*(?:[#b+-][0-9]+)*(?:\/[A-G][#b]?)?|N\.?C\.?|x[0-9]+|[0-9]+x)$/i;

const SECTION_HEADER_REGEX = /^(?:intro|verse|pre-?chorus|chorus|bridge|solo|outro|interlude|instrumental|hook|coda|tag|ending|breakdown|refrain)(?:\s*\d*|\s*[:-].*)?$/i;

const isSectionHeaderBracket = (innerText = '') =>
  SECTION_HEADER_REGEX.test(innerText.trim());

const isTabStaffLine = (line = '') =>
  /^\s*[eBGDAEa-g]?\s*\|[-0-9hbp/\\~^x().\s|]+\|\s*$/.test(line);

const isVoicingOrLickLine = (line = '') => {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (/^(?:special\s+voicings?|chord\s+voicings?|voicings?|tuning|lick\s*\d+|riff\s*\d+)\s*:?\s*$/i.test(trimmed)) {
    return true;
  }
  return /(?:^|\s)[x0-9]{5,6}(?:\s|$)/i.test(trimmed);
};

const stripInlineTabCues = (line = '') =>
  line.replace(/\s*(?:->|→)\s*(?:lick|riff|fill|solo|tab)\s*\d*\s*$/i, '').trimEnd();

const isChordOnlyLine = (line) => {
  const withoutCues = stripInlineTabCues(line);
  const cleaned = withoutCues.replace(/[|()/\\-]/g, ' ').trim();
  if (!cleaned) return false;
  const tokens = cleaned.split(/\s+/);
  return tokens.every((tok) => CHORD_TOKEN_REGEX.test(tok));
};

const convertChordsAboveLyricsToChordPro = (rawText = '') => {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const output = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];

    if (isTabStaffLine(rawLine) || isVoicingOrLickLine(rawLine)) {
      i += 1;
      continue;
    }

    const currentLine = stripInlineTabCues(rawLine);

    if (isChordOnlyLine(currentLine)) {
      const chordMatches = [];
      const regex = /\S+/g;
      let match;
      while ((match = regex.exec(currentLine)) !== null) {
        const token = match[0];
        if (CHORD_TOKEN_REGEX.test(token)) {
          chordMatches.push({ chord: token, index: match.index });
        }
      }

      const nextRaw = i + 1 < lines.length ? lines[i + 1] : '';
      const nextLine = stripInlineTabCues(nextRaw);
      const nextIsSectionHeader = /^\s*\[.*\]\s*$/.test(nextLine);
      const nextIsBlank = !nextLine.trim();
      const nextIsChords = isChordOnlyLine(nextLine);
      const nextIsTabOrVoicing = isTabStaffLine(nextRaw) || isVoicingOrLickLine(nextRaw);

      if (!nextIsBlank && !nextIsChords && !nextIsSectionHeader && !nextIsTabOrVoicing && chordMatches.length > 0) {
        let merged = nextLine;
        const maxChordPos = chordMatches[chordMatches.length - 1].index;
        if (merged.length < maxChordPos) {
          merged = merged.padEnd(maxChordPos, ' ');
        }

        for (let c = chordMatches.length - 1; c >= 0; c--) {
          const { chord, index } = chordMatches[c];
          merged = merged.slice(0, index) + `[${chord}]` + merged.slice(index);
        }
        output.push(merged.trimEnd());
        i += 2;
        continue;
      }

      const wrappedChords = currentLine.replace(/\S+/g, (tok) =>
        CHORD_TOKEN_REGEX.test(tok) ? `[${tok}]` : tok
      );
      output.push(wrappedChords.trimEnd());
      i += 1;
      continue;
    }

    output.push(currentLine);
    i += 1;
  }

  return output.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};

const transposeSingleNote = (note, steps, useFlats = false) => {
  const idx = NOTE_TO_INDEX[note];
  if (idx === undefined) return note;
  const nextIdx = (((idx + steps) % 12) + 12) % 12;
  return useFlats ? FLAT_SCALE[nextIdx] : SHARP_SCALE[nextIdx];
};

const transposeChordSymbol = (chord, steps = 0) => {
  const trimmed = chord.trim();
  if (!steps || /^N\.?C\.?$/i.test(trimmed) || /^(?:x[0-9]+|[0-9]+x)$/i.test(trimmed)) {
    return trimmed;
  }
  const match = trimmed.match(/^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/);
  if (!match) return chord;

  const [, root, quality, bass] = match;
  const useFlats = root.includes('b') && !root.includes('#');
  const newRoot = transposeSingleNote(root, steps, useFlats);
  const newBass = bass ? `/${transposeSingleNote(bass, steps, useFlats)}` : '';
  return `${newRoot}${quality}${newBass}`;
};

const renderChordProLyrics = (text, transposeSteps = 0, showChords = true, fontSize = 22) => {
  const lines = (text || '').split('\n');
  const hasAnyChords = /\[[^\]]+\]/.test(text || '');

  if (!hasAnyChords && showChords) {
    return (
      <div
        style={{
          fontSize: `${fontSize}px`,
          lineHeight: 1.65,
          whiteSpace: 'pre-wrap',
          color: '#ffffff',
          letterSpacing: '0.2px'
        }}
      >
        {text}
      </div>
    );
  }

  return (
    <div style={{ fontSize: `${fontSize}px`, color: '#ffffff' }}>
      {lines.map((rawLine, lineIdx) => {
        const trimmedLine = rawLine.trim();
        if (!trimmedLine) {
          return <div key={lineIdx} style={{ height: `${Math.round(fontSize * 0.85)}px` }} />;
        }

        if (!showChords && (isTabStaffLine(rawLine) || isVoicingOrLickLine(rawLine))) {
          return null;
        }

        const sectionMatch = trimmedLine.match(/^\[([^\]]+)\]$/);
        if (sectionMatch && isSectionHeaderBracket(sectionMatch[1])) {
          return (
            <div
              key={lineIdx}
              style={{
                color: '#9ca3af',
                fontWeight: 'bold',
                fontSize: '0.78em',
                textTransform: 'uppercase',
                letterSpacing: '1px',
                marginTop: '14px',
                marginBottom: '4px'
              }}
            >
              {sectionMatch[1]}
            </div>
          );
        }

        const cleanedInputLine = showChords ? rawLine : stripInlineTabCues(rawLine);
        const parts = cleanedInputLine.split(/(\[[^\]]+\])/g).filter((p) => p !== '');
        const segments = [];
        let pendingChord = '';

        parts.forEach((part) => {
          if (part.startsWith('[') && part.endsWith(']')) {
            const rawChord = part.slice(1, -1);
            const transposed = transposeChordSymbol(rawChord, transposeSteps);
            if (pendingChord) {
              segments.push({ chord: pendingChord, lyric: ' ' });
            }
            pendingChord = transposed;
          } else {
            segments.push({ chord: pendingChord, lyric: part });
            pendingChord = '';
          }
        });

        if (pendingChord) {
          segments.push({ chord: pendingChord, lyric: '' });
        }

        const lineHasChords = segments.some((s) => s.chord);
        const cleanLyric = segments.map((s) => s.lyric).join('');
        const lyricWithoutBars = cleanLyric.replace(/[|()\s]/g, '');

        if (!showChords) {
          if ((lineHasChords || isChordOnlyLine(cleanLyric)) && !lyricWithoutBars) {
            return null;
          }
          if (isChordOnlyLine(cleanLyric)) {
            return null;
          }
          return (
            <div key={lineIdx} style={{ lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
              {cleanLyric.trim() || '\u00A0'}
            </div>
          );
        }

        if (!lineHasChords) {
          return (
            <div key={lineIdx} style={{ lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
              {cleanLyric || '\u00A0'}
            </div>
          );
        }

        return (
          <div
            key={lineIdx}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'flex-end',
              marginBottom: '6px'
            }}
          >
            {segments.map((seg, segIdx) => (
              <span
                key={segIdx}
                style={{
                  display: 'inline-flex',
                  flexDirection: 'column',
                  whiteSpace: 'pre'
                }}
              >
                <span
                  style={{
                    color: '#fbbf24',
                    fontWeight: 'bold',
                    fontSize: '0.82em',
                    lineHeight: 1.15,
                    minHeight: '1.15em',
                    paddingRight: seg.lyric ? '2px' : '6px'
                  }}
                >
                  {seg.chord || '\u00A0'}
                </span>
                <span style={{ lineHeight: 1.35 }}>
                  {seg.lyric || '\u00A0'}
                </span>
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
};

const formatSeconds = (totalSec = 0) => {
  const sec = Math.max(0, Number(totalSec) || 0);
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
};

const parseDurationToSeconds = (str = '') => {
  const trimmed = str.trim();
  if (!trimmed) return 0;
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 60;
  const parts = trimmed.split(':');
  if (parts.length === 2) {
    const mins = parseInt(parts[0], 10) || 0;
    const secs = parseInt(parts[1], 10) || 0;
    return mins * 60 + Math.min(59, Math.max(0, secs));
  }
  return 0;
};

const fetchLyricsFromLrclib = async (title, artist) => {
  const cleanTitle = (title || '').trim();
  const cleanArtist = (artist || '').trim();
  if (!cleanTitle) return '';

  try {
    if (cleanArtist) {
      const exactUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(cleanArtist)}`;
      const exactRes = await fetch(exactUrl);
      if (exactRes.ok) {
        const exactData = await exactRes.json();
        if (exactData?.plainLyrics) return exactData.plainLyrics.trim();
      }
    }

    const searchQuery = encodeURIComponent(`${cleanTitle} ${cleanArtist}`.trim());
    const searchRes = await fetch(`https://lrclib.net/api/search?q=${searchQuery}`);
    if (searchRes.ok) {
      const results = await searchRes.json();
      const match = Array.isArray(results) ? results.find((r) => r.plainLyrics) : null;
      if (match?.plainLyrics) return match.plainLyrics.trim();
    }
  } catch (err) {
    console.error(`Lyrics lookup failed for ${cleanTitle}:`, err);
  }
  return '';
};

const buildCalendarDates = (dateStr, startTime) => {
  const cleanDate = (dateStr || '').replace(/-/g, '');
  let startStr = cleanDate;
  let endStr = cleanDate;

  if (startTime) {
    const [hh, mm] = startTime.split(':');
    const startDt = new Date(`${dateStr}T${hh || '20'}:${mm || '00'}:00`);
    const endDt = new Date(startDt.getTime() + 2 * 60 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    const fmtLocal = (d) =>
      `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
    startStr = fmtLocal(startDt);
    endStr = fmtLocal(endDt);
  } else {
    const nextDay = new Date(`${dateStr}T00:00:00`);
    nextDay.setDate(nextDay.getDate() + 1);
    endStr = nextDay.toISOString().split('T')[0].replace(/-/g, '');
  }

  return { cleanDate, startStr, endStr };
};

const buildGoogleCalendarUrl = (gig, bandName) => {
  const { startStr, endStr } = buildCalendarDates(gig.date, gig.startTime);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${bandName} — ${gig.venue}`,
    dates: `${startStr}/${endStr}`,
    location: gig.venue || '',
    details: [
      gig.details ? `Details: ${gig.details}` : '',
      gig.pay ? `Fee: ${gig.pay}` : ''
    ].filter(Boolean).join('\n')
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
};

const buildRehearsalGoogleCalendarUrl = (rehearsal, bandName) => {
  const { startStr, endStr } = buildCalendarDates(rehearsal.date, rehearsal.startTime);
  const locationName = rehearsal.location || 'Rehearsal Studio';
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${bandName} Rehearsal — ${locationName}`,
    dates: `${startStr}/${endStr}`,
    location: locationName,
    details: rehearsal.notes ? `Notes: ${rehearsal.notes}` : `${bandName} Rehearsal`
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
};

const downloadIcsFile = ({ uidPrefix, filenamePrefix, summary, location, description, dateStr, startTime }) => {
  const cleanDate = (dateStr || '').replace(/-/g, '');
  let dtStart = `DTSTART;VALUE=DATE:${cleanDate}`;
  let dtEnd = '';

  if (startTime) {
    const [hh, mm] = startTime.split(':');
    const startDt = new Date(`${dateStr}T${hh || '20'}:${mm || '00'}:00`);
    const endDt = new Date(startDt.getTime() + 2 * 60 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    const fmtLocal = (d) =>
      `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
    dtStart = `DTSTART:${fmtLocal(startDt)}`;
    dtEnd = `DTEND:${fmtLocal(endDt)}`;
  } else {
    const nextDay = new Date(`${dateStr}T00:00:00`);
    nextDay.setDate(nextDay.getDate() + 1);
    const endStr = nextDay.toISOString().split('T')[0].replace(/-/g, '');
    dtEnd = `DTEND;VALUE=DATE:${endStr}`;
  }

  const escapeIcs = (str) =>
    String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\n/g, '\\n');

  const icsLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Multi-Band Hub//Gig Calendar//EN',
    'BEGIN:VEVENT',
    `UID:${uidPrefix}@band-calendar`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`,
    dtStart,
    dtEnd,
    `SUMMARY:${escapeIcs(summary)}`,
    `LOCATION:${escapeIcs(location)}`,
    description ? `DESCRIPTION:${escapeIcs(description)}` : '',
    'END:VEVENT',
    'END:VCALENDAR'
  ].filter(Boolean);

  const blob = new Blob([icsLines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}-${cleanDate}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const downloadGigIcs = (gig, bandName) => {
  const description = [
    gig.details ? `Details: ${gig.details}` : '',
    gig.pay ? `Fee: ${gig.pay}` : ''
  ].filter(Boolean).join('\n');

  downloadIcsFile({
    uidPrefix: `gig-${gig.id || Date.now()}`,
    filenamePrefix: bandName.replace(/\s+/g, '-'),
    summary: `${bandName} — ${gig.venue}`,
    location: gig.venue,
    description,
    dateStr: gig.date,
    startTime: gig.startTime
  });
};

const downloadRehearsalIcs = (rehearsal, bandName) => {
  const locationName = rehearsal.location || 'Rehearsal Studio';
  downloadIcsFile({
    uidPrefix: `rehearsal-${rehearsal.id || Date.now()}`,
    filenamePrefix: `${bandName.replace(/\s+/g, '-')}-Rehearsal`,
    summary: `${bandName} Rehearsal — ${locationName}`,
    location: locationName,
    description: rehearsal.notes ? `Notes: ${rehearsal.notes}` : `${bandName} Rehearsal`,
    dateStr: rehearsal.date,
    startTime: rehearsal.startTime
  });
};

// --- REHEARSAL POLL WEEK & TIME HELPERS ---
const getMondayOfWeek = (dateStr) => {
  const base = dateStr ? new Date(`${dateStr}T12:00:00`) : new Date();
  const day = base.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  base.setDate(base.getDate() + diff);
  return base.toISOString().split('T')[0];
};

const getWeekDays = (mondayStr) => {
  const days = [];
  const start = new Date(`${mondayStr}T12:00:00`);
  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    days.push(d.toISOString().split('T')[0]);
  }
  return days;
};

const timeToMinutes = (timeStr = '') => {
  const [hh, mm] = timeStr.split(':').map(Number);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
  return hh * 60 + mm;
};

const minutesToTime = (mins) => {
  const hh = Math.floor(mins / 60);
  const mm = mins % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
};

const App = () => {
  const APP_VERSION = 'v2.4';

  const urlParams = new URLSearchParams(window.location.search);
  const isPartnerView = urlParams.get('view') === 'partners';
  const requestedPartnerBand = urlParams.get('band');
  const partnerBandParam = BANDS.some((b) => b.id === requestedPartnerBand)
    ? requestedPartnerBand
    : BANDS[0].id;

  // --- AUTH & BAND STATES ---
  const [authUser, setAuthUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [isFirstTimeSetup, setIsFirstTimeSetup] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginMessage, setLoginMessage] = useState('');

  const [profiles, setProfiles] = useState([]);
  const [activeBandId, setActiveBandId] = useState(
    localStorage.getItem('multiBandActiveId') || 'dirty-pop'
  );
  const [newMemberForm, setNewMemberForm] = useState({
    name: '',
    email: '',
    bands: ['dirty-pop']
  });

  // 6-Tab Navigation + Sub-Views
  const [activeTab, setActiveTab] = useState('gigs'); // 'gigs' | 'rehearsals' | 'calendar' | 'songs' | 'docs' | 'roster'
  const [gigsSubView, setGigsSubView] = useState('enquiries'); // 'enquiries' | 'confirmed' | 'past' | 'declined'
  const [songsSubView, setSongsSubView] = useState('setlists'); // 'setlists' | 'repertoire'

  // Offline & Update Status States
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState(() => localStorage.getItem('multiBandLastSynced') || '');

  useEffect(() => {
    const onUpdate = () => setUpdateAvailable(true);
    window.addEventListener('bandAppUpdateReady', onUpdate);
    return () => window.removeEventListener('bandAppUpdateReady', onUpdate);
  }, []);

  useEffect(() => {
    let isMounted = true;

    const verifyConnection = async () => {
      if (!navigator.onLine) {
        if (isMounted) setIsOnline(false);
        return;
      }
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3000);
        const res = await fetch(`/manifest.json?ping=${Date.now()}`, {
          method: 'HEAD',
          cache: 'no-store',
          signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (isMounted) setIsOnline(res.ok);
      } catch {
        if (isMounted) setIsOnline(false);
      }
    };

    verifyConnection();
    window.addEventListener('online', verifyConnection);
    window.addEventListener('offline', () => setIsOnline(false));
    const intervalId = setInterval(verifyConnection, 15000);

    return () => {
      isMounted = false;
      window.removeEventListener('online', verifyConnection);
      window.removeEventListener('offline', () => setIsOnline(false));
      clearInterval(intervalId);
    };
  }, []);

  // --- DATA STATES ---
  const [gigs, setGigs] = useState([]);
  const [newGig, setNewGig] = useState({ date: '', startTime: '', venue: '', customVenue: '', details: '', pay: '' });
  const [editingGigId, setEditingGigId] = useState(null);
  const [editFormData, setEditFormData] = useState({ date: '', startTime: '', venue: '', customVenue: '', details: '', pay: '' });

  // Rehearsals Data
  const [rehearsals, setRehearsals] = useState([]);
  const [newRehearsal, setNewRehearsal] = useState({ date: '', startTime: '19:30', location: '', notes: '' });
  const [editingRehearsalId, setEditingRehearsalId] = useState(null);
  const [editRehearsalData, setEditRehearsalData] = useState({ date: '', startTime: '', location: '', notes: '' });

  // Rehearsal Availability Polls
  const [rehearsalPolls, setRehearsalPolls] = useState([]);
  const [newPollWeekDate, setNewPollWeekDate] = useState('');
  const [newPollNotes, setNewPollNotes] = useState('');

  const [blackouts, setBlackouts] = useState([]);
  const [newBlackout, setNewBlackout] = useState({ startDate: '', endDate: '', reason: '' });

  // Songs, Chords, Transposition, Teleprompter Auto-Scroll & Stage Setlist States
  const [songs, setSongs] = useState([]);
  const [newSong, setNewSong] = useState({ title: '', artist: '', durationInput: '', capo: 0, status: 'Idea' });
  const [isFetchingDurations, setIsFetchingDurations] = useState(false);
  const [isFetchingLyrics, setIsFetchingLyrics] = useState(false);
  const [activeLyricsSongId, setActiveLyricsSongId] = useState(null);
  const [lyricsDraft, setLyricsDraft] = useState('');
  const [isEditingLyrics, setIsEditingLyrics] = useState(false);
  const [lyricsFontSize, setLyricsFontSize] = useState(22);
  const [transposeSteps, setTransposeSteps] = useState(0);
  const [capoDraft, setCapoDraft] = useState(0);
  const [showChords, setShowChords] = useState(true);
  const [isAutoScrolling, setIsAutoScrolling] = useState(false);
  const [showTeleprompterControls, setShowTeleprompterControls] = useState(true);
  const [isStageFullscreen, setIsStageFullscreen] = useState(false);
  const [scrollSpeed, setScrollSpeed] = useState(28);
  const lyricsContainerRef = useRef(null);
  const lyricsTextareaRef = useRef(null);
  const scrollAccumulatorRef = useRef(0);

  // Timed Setlist Builder + Saved Firestore Setlists + Full-Screen Stage Setlist
  const [savedSetlists, setSavedSetlists] = useState([]);
  const [editingSetlistId, setEditingSetlistId] = useState(null);
  const [setlistTitle, setSetlistTitle] = useState('');
  const [targetMinutes, setTargetMinutes] = useState(45);
  const [selectedSetlistSongIds, setSelectedSetlistSongIds] = useState([]);
  const [isSetlistFullscreen, setIsSetlistFullscreen] = useState(false);
  const [setlistFontSize, setSetlistFontSize] = useState(24);
  const [playedSetlistIndices, setPlayedSetlistIndices] = useState([]);

  const [documents, setDocuments] = useState([]);
  const [uploadFile, setUploadFile] = useState(null);
  const [docType, setDocType] = useState('PLI Certificate');
  const [isUploading, setIsUploading] = useState(false);

  const popularVenues = [
    "Other/Custom Venue..."
  ];

  const matchedProfile = authUser
    ? profiles.find(
        (p) =>
          p.id === authUser.uid ||
          (p.email && authUser.email && p.email.toLowerCase() === authUser.email.toLowerCase())
      )
    : null;

  const currentUser = authUser
    ? (matchedProfile?.name || authUser.email || 'Admin')
    : '';

  const allowedBandIds = useMemo(
    () => (matchedProfile ? (matchedProfile.bands || []) : []),
    [matchedProfile]
  );

  const effectiveBandId = isPartnerView
    ? partnerBandParam
    : (allowedBandIds.includes(activeBandId) ? activeBandId : (allowedBandIds[0] || BANDS[0].id));

  const currentBand = BANDS.find((b) => b.id === effectiveBandId) || BANDS[0];

  const getRosterForBand = (bandId) =>
    profiles
      .filter((p) => (p.bands || []).includes(bandId) && p.name)
      .map((p) => p.name);

  const bandRoster = getRosterForBand(effectiveBandId);

  const requiredMembersForConfirmation = bandRoster.length > 0
    ? bandRoster
    : (currentUser ? [currentUser] : []);

  useEffect(() => {
    if (!isPartnerView) return;
    const manifestLink = document.querySelector('link[rel="manifest"]');
    if (manifestLink) {
      manifestLink.setAttribute('href', '/manifest-partners.json');
    }
    document.title = `${currentBand.name} Gig Diary`;
  }, [isPartnerView, currentBand.name]);

  useEffect(() => {
    if (!isPartnerView && allowedBandIds.includes(effectiveBandId)) {
      localStorage.setItem('multiBandActiveId', effectiveBandId);
    }
  }, [effectiveBandId, allowedBandIds, isPartnerView]);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthLoading(false);
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    if (authUser && currentUser && !isPartnerView) {
      requestNotificationPermission(currentUser);
    }
  }, [authUser, currentUser, isPartnerView]);

  // Keep phone/tablet screen awake while full-screen lyrics or stage setlist is open
  useEffect(() => {
    if ((!activeLyricsSongId && !isSetlistFullscreen) || !('wakeLock' in navigator)) return;
    let wakeLock = null;
    navigator.wakeLock.request('screen')
      .then((lock) => { wakeLock = lock; })
      .catch(() => {});
    return () => {
      if (wakeLock) wakeLock.release().catch(() => {});
    };
  }, [activeLyricsSongId, isSetlistFullscreen]);

  // Smooth sub-pixel auto-scroll loop for lyrics teleprompter
  useEffect(() => {
    if (!isAutoScrolling || !activeLyricsSongId || isEditingLyrics) return;

    let rafId = null;
    let lastTime = performance.now();
    if (lyricsContainerRef.current) {
      scrollAccumulatorRef.current = lyricsContainerRef.current.scrollTop;
    }

    const step = (now) => {
      const container = lyricsContainerRef.current;
      if (!container) return;

      const deltaSec = (now - lastTime) / 1000;
      lastTime = now;

      if (Math.abs(container.scrollTop - scrollAccumulatorRef.current) > 3) {
        scrollAccumulatorRef.current = container.scrollTop;
      }

      scrollAccumulatorRef.current += scrollSpeed * deltaSec;
      container.scrollTop = scrollAccumulatorRef.current;

      if (container.scrollTop + container.clientHeight >= container.scrollHeight - 2) {
        setIsAutoScrolling(false);
        return;
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isAutoScrolling, scrollSpeed, activeLyricsSongId, isEditingLyrics]);

  // Sync tabs & full-screen overlays with mobile phone Back button
  const navigateTab = (nextTab) => {
    setActiveTab(nextTab);
    if (nextTab !== 'gigs') {
      window.history.pushState({ view: 'tab', tab: nextTab }, '');
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      if (activeLyricsSongId) {
        setIsAutoScrolling(false);
        setIsEditingLyrics(false);
        setIsStageFullscreen(false);
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
        setActiveLyricsSongId(null);
        return;
      }

      if (isSetlistFullscreen) {
        setIsSetlistFullscreen(false);
        return;
      }

      if (activeTab !== 'gigs') {
        setEditingGigId(null);
        setEditingRehearsalId(null);
        setActiveTab('gigs');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeLyricsSongId, isSetlistFullscreen, activeTab]);

  useEffect(() => {
    const qGigs = query(collection(db, 'gigs'), orderBy('date'));
    const unsubGigs = onSnapshot(qGigs, (snapshot) => {
      setGigs(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    if (isPartnerView) {
      return () => unsubGigs();
    }

    const recordServerSync = () => {
      const stamp = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      setLastSyncedAt(stamp);
      localStorage.setItem('multiBandLastSynced', stamp);
    };

    const qRehearsals = query(collection(db, 'rehearsals'), orderBy('date'));
    const unsubRehearsals = onSnapshot(qRehearsals, (snapshot) => {
      setRehearsals(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    const qPolls = query(collection(db, 'rehearsalPolls'), orderBy('weekStart', 'desc'));
    const unsubPolls = onSnapshot(qPolls, (snapshot) => {
      setRehearsalPolls(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    const qBlackouts = query(collection(db, 'blackouts'));
    const unsubBlackouts = onSnapshot(qBlackouts, (snapshot) => {
      setBlackouts(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    const qSongs = query(collection(db, 'songs'));
    const unsubSongs = onSnapshot(qSongs, (snapshot) => {
      setSongs(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
      if (!snapshot.metadata.fromCache) recordServerSync();
    });

    const qSetlists = query(collection(db, 'setlists'), orderBy('updatedAt', 'desc'));
    const unsubSetlists = onSnapshot(qSetlists, (snapshot) => {
      setSavedSetlists(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
      if (!snapshot.metadata.fromCache) recordServerSync();
    });

    const qDocs = query(collection(db, 'documents'), orderBy('uploadDate', 'desc'));
    const unsubDocs = onSnapshot(qDocs, (snapshot) => {
      setDocuments(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    const qUsers = query(collection(db, 'users'));
    const unsubUsers = onSnapshot(qUsers, (snapshot) => {
      setProfiles(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    return () => {
      unsubGigs();
      unsubRehearsals();
      unsubPolls();
      unsubBlackouts();
      unsubSongs();
      unsubSetlists();
      unsubDocs();
      unsubUsers();
    };
  }, [isPartnerView]);

  const handleSelectBand = (bandId) => {
    setActiveBandId(bandId);
    setEditingGigId(null);
    setEditingRehearsalId(null);
    setEditingSetlistId(null);
    setSelectedSetlistSongIds([]);
    setPlayedSetlistIndices([]);
    setSetlistTitle('');
  };

  // --- AUTH HANDLERS ---
  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoginMessage('');
    const normalizedEmail = loginEmail.trim().toLowerCase();

    if (!isFirstTimeSetup) {
      try {
        await signInWithEmailAndPassword(auth, normalizedEmail, loginPassword);
        setLoginPassword('');
      } catch (err) {
        setLoginError(err.message);
      }
      return;
    }

    if (loginPassword.length < 6) {
      setLoginError('Password must be at least 6 characters.');
      return;
    }
    if (loginPassword !== confirmPassword) {
      setLoginError('Passwords do not match.');
      return;
    }

    try {
      const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, loginPassword);
      const qMatch = query(collection(db, 'users'), where('email', '==', normalizedEmail));
      const snap = await getDocs(qMatch);

      if (snap.empty) {
        await deleteUser(cred.user);
        setLoginError('That email is not on the band roster yet. Ask your band admin to add your email in the Roster tab first.');
        return;
      }

      const rosterDoc = snap.docs[0];
      await updateDoc(doc(db, 'users', rosterDoc.id), { uid: cred.user.uid });
      setLoginPassword('');
      setConfirmPassword('');
      setIsFirstTimeSetup(false);
    } catch (err) {
      setLoginError(err.message);
    }
  };

  const handleForgotPassword = async () => {
    setLoginError('');
    setLoginMessage('');
    const normalizedEmail = loginEmail.trim().toLowerCase();
    if (!normalizedEmail) {
      setLoginError('Enter your email address above first, then click Forgot Password.');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, normalizedEmail);
      setLoginMessage(`Password reset link sent to ${normalizedEmail}. Check your inbox (and spam folder).`);
    } catch (err) {
      setLoginError(err.message);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
  };

  // --- ROSTER HANDLERS ---
  const handleAddRosterMember = async (e) => {
    e.preventDefault();
    if (!newMemberForm.name.trim()) return alert('Member name is required.');
    const normalizedEmail = newMemberForm.email.trim().toLowerCase();
    if (!normalizedEmail) return alert('Email address is required so they can set their password.');
    const selectedBands = newMemberForm.bands.length ? newMemberForm.bands : [effectiveBandId];
    const docId = `member_${Date.now()}`;
    await setDoc(doc(db, 'users', docId), {
      name: newMemberForm.name.trim(),
      email: normalizedEmail,
      bands: selectedBands
    });
    setNewMemberForm({ name: '', email: '', bands: [effectiveBandId] });
  };

  const toggleMemberBand = async (profile, bandId) => {
    const currentBands = profile.bands || [];
    const nextBands = currentBands.includes(bandId)
      ? currentBands.filter((b) => b !== bandId)
      : [...currentBands, bandId];
    await updateDoc(doc(db, 'users', profile.id), { bands: nextBands });
  };

  const deleteRosterMember = async (profileId, name) => {
    if (window.confirm(`Remove ${name} from the roster?`)) {
      await deleteDoc(doc(db, 'users', profileId));
    }
  };

  // --- CROSS-BAND CLASH HELPER ---
  const getCrossBandMemberClashes = (dateStr, targetBandId = effectiveBandId) => {
    if (!dateStr) return [];
    const targetMembers = getRosterForBand(targetBandId);
    const activeTargetMembers = targetMembers.length > 0 ? targetMembers : (currentUser ? [currentUser] : []);

    const otherGigsOnDate = gigs.filter(
      (g) =>
        g.date === dateStr &&
        (g.bandId || 'dirty-pop') !== targetBandId &&
        !g.declined
    );

    const clashes = [];
    otherGigsOnDate.forEach((og) => {
      const otherBandId = og.bandId || 'dirty-pop';
      const otherBandObj = BANDS.find((b) => b.id === otherBandId);
      const otherRoster = getRosterForBand(otherBandId);
      const membersInOtherGig = otherRoster.length > 0 ? otherRoster : (currentUser ? [currentUser] : []);
      const isOtherConfirmed =
        membersInOtherGig.length > 0 &&
        membersInOtherGig.every((m) => og.availability?.[m] === 'Available');

      activeTargetMembers.forEach((member) => {
        const isShared =
          membersInOtherGig.includes(member) ||
          og.availability?.[member] === 'Available';
        if (isShared) {
          clashes.push({
            member,
            otherBandName: otherBandObj?.name || 'Other Band',
            venue: og.venue,
            isConfirmed: isOtherConfirmed
          });
        }
      });
    });

    return clashes;
  };

  // --- GIG & REHEARSAL FILTERING (SCOPED TO ACTIVE BAND) ---
  const todayStr = new Date(new Date().getTime() - (new Date().getTimezoneOffset() * 60000)).toISOString().split('T')[0];
  const bandGigs = gigs.filter((g) => (g.bandId || 'dirty-pop') === effectiveBandId);
  const activeGigs = bandGigs.filter((g) => !g.declined);
  const upcomingGigs = activeGigs.filter((g) => g.date >= todayStr);

  const isGigConfirmed = (g) =>
    requiredMembersForConfirmation.length > 0 &&
    requiredMembersForConfirmation.every((m) => g.availability?.[m] === 'Available');

  const confirmedGigs = upcomingGigs
    .filter(isGigConfirmed)
    .sort((a, b) => a.date.localeCompare(b.date));

  const enquiryGigs = upcomingGigs
    .filter((g) => !isGigConfirmed(g))
    .sort((a, b) => a.date.localeCompare(b.date));

  const pastGigs = activeGigs.filter((g) => g.date < todayStr).reverse();
  const declinedGigs = bandGigs
    .filter((g) => g.declined)
    .sort((a, b) => b.date.localeCompare(a.date));

  const bandRehearsals = rehearsals.filter((r) => (r.bandId || 'dirty-pop') === effectiveBandId);
  const upcomingRehearsals = bandRehearsals
    .filter((r) => r.date >= todayStr)
    .sort((a, b) => a.date.localeCompare(b.date));
  const pastRehearsals = bandRehearsals
    .filter((r) => r.date < todayStr)
    .sort((a, b) => b.date.localeCompare(a.date));

  const bandRehearsalPolls = rehearsalPolls.filter((p) => (p.bandId || 'dirty-pop') === effectiveBandId);

  // --- GIG HANDLERS ---
  const handleAddGig = async (e) => {
    e.preventDefault();
    const finalVenue = newGig.venue === "Other/Custom Venue..." ? newGig.customVenue : newGig.venue;
    if (!newGig.date || !finalVenue) return alert("Date and venue required.");

    const availability = {};
    requiredMembersForConfirmation.forEach((m) => {
      availability[m] = 'Pending';
    });
    if (currentUser) {
      availability[currentUser] = 'Available';
    }

    try {
      await addDoc(collection(db, 'gigs'), {
        ...newGig,
        bandId: effectiveBandId,
        venue: finalVenue,
        addedByUserId: currentUser,
        availability
      });
      setNewGig({ date: '', startTime: '', venue: '', customVenue: '', details: '', pay: '' });
      setGigsSubView('enquiries');
      setActiveTab('gigs');
    } catch (error) {
      alert("Save failed: " + error.message);
    }
  };

  const setAvailability = async (gigId, newStatus) => {
    await updateDoc(doc(db, 'gigs', gigId), { [`availability.${currentUser}`]: newStatus });
  };

  const deleteGig = async (id) => {
    if (gigsSubView === 'enquiries') {
      if (window.confirm("Move this enquiry to Declined?")) {
        await updateDoc(doc(db, 'gigs', id), { declined: true, declinedAt: Date.now() });
      }
    } else if (window.confirm("Permanently delete this gig?")) {
      await deleteDoc(doc(db, 'gigs', id));
    }
  };

  const reinstateGig = async (id) => {
    if (window.confirm("Move this gig back to Enquiries?")) {
      await updateDoc(doc(db, 'gigs', id), {
        declined: false,
        declinedAt: null,
        unavailableSince: null
      });
      setGigsSubView('enquiries');
      setActiveTab('gigs');
    }
  };

  const handleEditClick = (gig) => {
    setEditingGigId(gig.id);
    const isPop = popularVenues.includes(gig.venue);
    setEditFormData({
      ...gig,
      venue: isPop ? gig.venue : 'Other/Custom Venue...',
      customVenue: isPop ? '' : gig.venue
    });
  };

  const handleSaveEdit = async (id) => {
    const finalVenue = editFormData.venue === "Other/Custom Venue..." ? editFormData.customVenue : editFormData.venue;
    await updateDoc(doc(db, 'gigs', id), { ...editFormData, venue: finalVenue });
    setEditingGigId(null);
  };

  // --- REHEARSAL HANDLERS ---
  const handleAddRehearsal = async (e) => {
    e.preventDefault();
    if (!newRehearsal.date || !newRehearsal.location.trim()) {
      return alert("Date and rehearsal location required.");
    }

    const availability = {};
    requiredMembersForConfirmation.forEach((m) => {
      availability[m] = 'Pending';
    });
    if (currentUser) {
      availability[currentUser] = 'Available';
    }

    try {
      await addDoc(collection(db, 'rehearsals'), {
        bandId: effectiveBandId,
        date: newRehearsal.date,
        startTime: newRehearsal.startTime,
        location: newRehearsal.location.trim(),
        notes: newRehearsal.notes.trim(),
        addedByUserId: currentUser,
        availability
      });
      setNewRehearsal({ date: '', startTime: '19:30', location: '', notes: '' });
    } catch (error) {
      alert("Save failed: " + error.message);
    }
  };

  const setRehearsalAvailability = async (rehearsalId, newStatus) => {
    await updateDoc(doc(db, 'rehearsals', rehearsalId), {
      [`availability.${currentUser}`]: newStatus
    });
  };

  const handleEditRehearsalClick = (rehearsal) => {
    setEditingRehearsalId(rehearsal.id);
    setEditRehearsalData({
      date: rehearsal.date || '',
      startTime: rehearsal.startTime || '',
      location: rehearsal.location || '',
      notes: rehearsal.notes || ''
    });
  };

  const handleSaveRehearsalEdit = async (id) => {
    if (!editRehearsalData.date || !editRehearsalData.location.trim()) {
      return alert("Date and location required.");
    }
    await updateDoc(doc(db, 'rehearsals', id), {
      date: editRehearsalData.date,
      startTime: editRehearsalData.startTime,
      location: editRehearsalData.location.trim(),
      notes: editRehearsalData.notes.trim()
    });
    setEditingRehearsalId(null);
  };

  const deleteRehearsal = async (id) => {
    if (window.confirm("Delete this rehearsal?")) {
      await deleteDoc(doc(db, 'rehearsals', id));
    }
  };

  // --- REHEARSAL AVAILABILITY POLL HANDLERS ---
  const handleCreateRehearsalPoll = async (e) => {
    e.preventDefault();
    if (!newPollWeekDate) return alert('Pick any date in the target week.');
    const weekStart = getMondayOfWeek(newPollWeekDate);

    const duplicate = bandRehearsalPolls.find((p) => p.weekStart === weekStart && p.status !== 'closed');
    if (duplicate) {
      return alert(`An open poll for week commencing ${new Date(weekStart).toLocaleDateString('en-GB')} already exists!`);
    }

    try {
      await addDoc(collection(db, 'rehearsalPolls'), {
        bandId: effectiveBandId,
        weekStart,
        notes: newPollNotes.trim(),
        createdBy: currentUser,
        createdAt: Date.now(),
        status: 'open',
        responses: {}
      });
      setNewPollWeekDate('');
      setNewPollNotes('');
    } catch (err) {
      alert('Failed to create poll: ' + err.message);
    }
  };

  const handleTogglePollDay = async (poll, dateStr) => {
    const memberResponses = poll.responses?.[currentUser] || {};
    const updatedMemberResponses = { ...memberResponses };

    if (updatedMemberResponses[dateStr]) {
      delete updatedMemberResponses[dateStr];
    } else {
      updatedMemberResponses[dateStr] = { from: '19:00', to: '22:00' };
    }

    await updateDoc(doc(db, 'rehearsalPolls', poll.id), {
      [`responses.${currentUser}`]: updatedMemberResponses
    });
  };

  const handleUpdatePollTime = async (poll, dateStr, field, value) => {
    const existingSlot = poll.responses?.[currentUser]?.[dateStr] || { from: '19:00', to: '22:00' };
    await updateDoc(doc(db, 'rehearsalPolls', poll.id), {
      [`responses.${currentUser}.${dateStr}`]: {
        ...existingSlot,
        [field]: value
      }
    });
  };

  const handleBookFromPoll = async (poll, dateStr, startTime, endTime) => {
    const location = window.prompt(
      `Confirm rehearsal room / location for ${new Date(dateStr).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} (${startTime}–${endTime}):`,
      'Rehearsal Studio'
    );
    if (location === null || !location.trim()) return;

    const availability = {};
    requiredMembersForConfirmation.forEach((m) => {
      availability[m] = poll.responses?.[m]?.[dateStr] ? 'Available' : 'Pending';
    });

    await addDoc(collection(db, 'rehearsals'), {
      bandId: effectiveBandId,
      date: dateStr,
      startTime,
      location: location.trim(),
      notes: `Window: ${startTime}–${endTime}${poll.notes ? ` • ${poll.notes}` : ''}`,
      addedByUserId: currentUser,
      availability
    });

    await updateDoc(doc(db, 'rehearsalPolls', poll.id), {
      status: 'booked',
      bookedDate: dateStr,
      bookedTime: `${startTime}–${endTime}`
    });
  };

  const handleDeleteRehearsalPoll = async (pollId) => {
    if (window.confirm('Delete this rehearsal availability poll?')) {
      await deleteDoc(doc(db, 'rehearsalPolls', pollId));
    }
  };

  // --- BLACKOUT HANDLERS ---
  const handleAddBlackout = async (e) => {
    e.preventDefault();
    if (!newBlackout.startDate) return alert("Start date required");
    const end = newBlackout.endDate || newBlackout.startDate;
    if (end < newBlackout.startDate) return alert("End date cannot be before start date");

    await addDoc(collection(db, 'blackouts'), {
      startDate: newBlackout.startDate,
      endDate: end,
      reason: newBlackout.reason,
      member: currentUser
    });
    setNewBlackout({ startDate: '', endDate: '', reason: '' });
  };

  const deleteBlackout = async (id) => {
    if (window.confirm("Remove this blackout block?")) await deleteDoc(doc(db, 'blackouts', id));
  };

  // --- SONG, CHORDS, LYRICS & TELEPROMPTER HANDLERS ---
  const bandSongs = songs.filter((s) => (s.bandId || 'dirty-pop') === effectiveBandId);

  const handleAddSong = async (e) => {
    e.preventDefault();
    if (!newSong.title) return alert("Song title required");
    const durationSec = parseDurationToSeconds(newSong.durationInput);
    const fetchedLyrics = newSong.status === 'Active'
      ? await fetchLyricsFromLrclib(newSong.title, newSong.artist)
      : '';

    await addDoc(collection(db, 'songs'), {
      title: newSong.title,
      artist: newSong.artist,
      durationSec,
      capo: Number(newSong.capo) || 0,
      transposeSteps: 0,
      lyrics: fetchedLyrics,
      status: newSong.status,
      bandId: effectiveBandId,
      suggestedBy: currentUser,
      dateAdded: new Date().toISOString(),
      votes: [currentUser]
    });
    setNewSong({ title: '', artist: '', durationInput: '', capo: 0, status: 'Idea' });
  };

  const handleSeedCultSongs = async () => {
    const existingTitles = new Set(bandSongs.map((s) => s.title.toLowerCase()));
    const toAdd = CULT_PRESET_SONGS.filter((s) => !existingTitles.has(s.title.toLowerCase()));

    if (toAdd.length === 0) {
      return alert('All 20 Cult classics are already in the Cult Fiction repertoire!');
    }

    for (const s of toAdd) {
      await addDoc(collection(db, 'songs'), {
        title: s.title,
        artist: s.artist,
        durationSec: s.durationSec,
        capo: 0,
        transposeSteps: 0,
        lyrics: '',
        status: 'Active',
        bandId: 'cult-fiction',
        suggestedBy: currentUser || 'Admin',
        dateAdded: new Date().toISOString(),
        votes: currentUser ? [currentUser] : []
      });
    }
    alert(`Added ${toAdd.length} Cult classics to Active Repertoire!`);
  };

  const handleAutoFillSongLengths = async () => {
    const missing = bandSongs.filter((s) => !s.durationSec || s.durationSec <= 0);
    if (missing.length === 0) {
      return alert('All songs already have lengths set!');
    }

    setIsFetchingDurations(true);
    let updatedCount = 0;

    for (const song of missing) {
      try {
        const term = encodeURIComponent(`${song.title} ${song.artist || ''}`.trim());
        const res = await fetch(`https://itunes.apple.com/search?term=${term}&entity=song&limit=1`);
        const data = await res.json();
        const trackTimeMillis = data.results?.[0]?.trackTimeMillis;

        if (trackTimeMillis) {
          const durationSec = Math.round(trackTimeMillis / 1000);
          await updateDoc(doc(db, 'songs', song.id), { durationSec });
          updatedCount++;
        }
      } catch (err) {
        console.error(`Failed lookup for ${song.title}:`, err);
      }
    }

    setIsFetchingDurations(false);
    alert(`Auto-filled lengths for ${updatedCount} of ${missing.length} songs!`);
  };

  const handleAutoFillRepertoireLyrics = async () => {
    const currentActive = bandSongs.filter((s) => s.status === 'Active');
    const missing = currentActive.filter((s) => !s.lyrics || !s.lyrics.trim());
    if (missing.length === 0) {
      return alert('All songs in Current Repertoire already have lyrics imported!');
    }

    setIsFetchingLyrics(true);
    let updatedCount = 0;

    for (const song of missing) {
      const lyricsText = await fetchLyricsFromLrclib(song.title, song.artist);
      if (lyricsText) {
        await updateDoc(doc(db, 'songs', song.id), { lyrics: lyricsText });
        updatedCount++;
      }
    }

    setIsFetchingLyrics(false);
    alert(`Imported lyrics for ${updatedCount} of ${missing.length} songs!`);
  };

  const handleOpenLyricsModal = (song) => {
    window.history.pushState({ view: 'lyrics', songId: song.id }, '');
    setActiveLyricsSongId(song.id);
    setLyricsDraft(song.lyrics || '');
    setIsEditingLyrics(!song.lyrics);
    setTransposeSteps(Number(song.transposeSteps) || 0);
    setCapoDraft(Number(song.capo) || 0);
    setShowChords(true);
    setIsAutoScrolling(false);
    setShowTeleprompterControls(true);
    setIsStageFullscreen(false);
    scrollAccumulatorRef.current = 0;

    if (song.scrollSpeed) {
      setScrollSpeed(song.scrollSpeed);
    } else if (song.durationSec > 0 && song.lyrics) {
      const lineCount = song.lyrics.split('\n').length;
      const estimatedHeight = lineCount * (lyricsFontSize * 1.85);
      const autoSpeed = Math.round(estimatedHeight / song.durationSec);
      setScrollSpeed(Math.min(120, Math.max(8, autoSpeed)));
    } else {
      setScrollSpeed(28);
    }
  };

  const handleSaveSongScrollSpeed = async (song) => {
    if (!song?.id) return;
    await updateDoc(doc(db, 'songs', song.id), {
      scrollSpeed: Number(scrollSpeed)
    });
    alert(`Saved ${scrollSpeed} px/s scroll speed for "${song.title}"!`);
  };

  const handleSaveSongKeyAndCapo = async (song) => {
    if (!song?.id) return;
    await updateDoc(doc(db, 'songs', song.id), {
      transposeSteps: Number(transposeSteps) || 0,
      capo: Number(capoDraft) || 0
    });
    alert(`Saved key (${transposeSteps >= 0 ? `+${transposeSteps}` : transposeSteps} st) & Capo ${capoDraft} for "${song.title}"!`);
  };

  const handleInsertChordToken = (chordName) => {
    const token = `[${chordName}]`;
    const textarea = lyricsTextareaRef.current;
    if (!textarea) {
      setLyricsDraft((prev) => `${prev}${token}`);
      return;
    }
    const start = textarea.selectionStart ?? lyricsDraft.length;
    const end = textarea.selectionEnd ?? lyricsDraft.length;
    const updated = lyricsDraft.slice(0, start) + token + lyricsDraft.slice(end);
    setLyricsDraft(updated);
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + token.length, start + token.length);
    }, 0);
  };

  const handleConvertPastedChords = () => {
    if (!lyricsDraft.trim()) return;
    const converted = convertChordsAboveLyricsToChordPro(lyricsDraft);
    setLyricsDraft(converted);
  };

  const handleCloseLyricsModal = () => {
    setIsAutoScrolling(false);
    setIsEditingLyrics(false);
    setIsStageFullscreen(false);
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    setActiveLyricsSongId(null);
  };

  const handleToggleStageFullscreen = () => {
    const nextState = !isStageFullscreen;
    setIsStageFullscreen(nextState);
    if (nextState) {
      setShowTeleprompterControls(false);
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } else {
      setShowTeleprompterControls(true);
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
  };

  const handleResetScrollTop = () => {
    scrollAccumulatorRef.current = 0;
    if (lyricsContainerRef.current) {
      lyricsContainerRef.current.scrollTop = 0;
    }
  };

  const handleSaveLyrics = async () => {
    if (!activeLyricsSongId) return;
    await updateDoc(doc(db, 'songs', activeLyricsSongId), {
      lyrics: lyricsDraft.trim(),
      transposeSteps: Number(transposeSteps) || 0,
      capo: Number(capoDraft) || 0
    });
  };

  const handleRefetchSingleSongLyrics = async (song) => {
    setIsFetchingLyrics(true);
    const lyricsText = await fetchLyricsFromLrclib(song.title, song.artist);
    setIsFetchingLyrics(false);
    if (lyricsText) {
      setLyricsDraft(lyricsText);
      await updateDoc(doc(db, 'songs', song.id), { lyrics: lyricsText });
    } else {
      alert('No lyrics match found online—paste them manually.');
    }
  };

  const deleteSong = async (id) => {
    if (window.confirm("Delete this song?")) {
      await deleteDoc(doc(db, 'songs', id));
      setSelectedSetlistSongIds((prev) => prev.filter((sid) => sid !== id));
    }
  };

  const toggleSongVote = async (song, voteType) => {
    const yesVotes = song.votes || [];
    const noVotes = song.noVotes || [];
    let newYesVotes = yesVotes;
    let newNoVotes = noVotes;

    if (voteType === 'yes') {
      const hasVotedYes = yesVotes.includes(currentUser);
      newYesVotes = hasVotedYes ? yesVotes.filter((u) => u !== currentUser) : [...yesVotes, currentUser];
      newNoVotes = noVotes.filter((u) => u !== currentUser);
    } else {
      const hasVotedNo = noVotes.includes(currentUser);
      newNoVotes = hasVotedNo ? noVotes.filter((u) => u !== currentUser) : [...noVotes, currentUser];
      newYesVotes = yesVotes.filter((u) => u !== currentUser);
    }

    await updateDoc(doc(db, 'songs', song.id), { votes: newYesVotes, noVotes: newNoVotes });
  };

  const handleAddToSet = async (song) => {
    try {
      const fetchedLyrics = song.lyrics?.trim()
        ? song.lyrics
        : await fetchLyricsFromLrclib(song.title, song.artist);

      await updateDoc(doc(db, 'songs', song.id), {
        status: 'Active',
        dateLearned: new Date().toISOString(),
        ...(fetchedLyrics ? { lyrics: fetchedLyrics } : {})
      });
    } catch (error) {
      console.error("Failed to update song status:", error);
      alert("Error moving song. Check your connection.");
    }
  };

  const handleRejectSong = async (songId, songTitle) => {
    if (window.confirm(`Are you sure you want to scrap "${songTitle}"?`)) {
      try {
        await deleteDoc(doc(db, 'songs', songId));
      } catch (error) {
        console.error("Failed to delete song idea:", error);
      }
    }
  };

  const addSongToSetlist = (songId) => {
    setSelectedSetlistSongIds((prev) => [...prev, songId]);
  };

  const moveSetlistItem = (index, direction) => {
    const validIds = selectedSetlistSongIds.filter((id) =>
      bandSongs.some((s) => s.id === id)
    );
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= validIds.length) return;

    const [movedId] = validIds.splice(index, 1);
    validIds.splice(targetIdx, 0, movedId);
    setSelectedSetlistSongIds(validIds);
  };

  const removeSetlistItem = (index) => {
    const validIds = selectedSetlistSongIds.filter((id) =>
      bandSongs.some((s) => s.id === id)
    );
    setSelectedSetlistSongIds(validIds.filter((_, idx) => idx !== index));
  };

  // --- SAVED SETLISTS (FIRESTORE + DOCS SYNC) ---
  const bandSetlists = savedSetlists.filter((sl) => (sl.bandId || 'dirty-pop') === effectiveBandId);

  const handleSaveSetlist = async () => {
    const validIds = selectedSetlistSongIds.filter((id) =>
      bandSongs.some((s) => s.id === id)
    );
    if (validIds.length === 0) return alert('Add at least one song to the setlist before saving.');
    const payload = {
      bandId: effectiveBandId,
      title: setlistTitle.trim() || 'Untitled Setlist',
      targetMinutes: Number(targetMinutes) || 45,
      songIds: validIds,
      totalSeconds: totalSetSeconds,
      updatedBy: currentUser,
      updatedAt: new Date().toISOString()
    };

    try {
      if (editingSetlistId) {
        await updateDoc(doc(db, 'setlists', editingSetlistId), payload);
      } else {
        const refDoc = await addDoc(collection(db, 'setlists'), payload);
        setEditingSetlistId(refDoc.id);
      }
      setSelectedSetlistSongIds(validIds);
      alert('Setlist saved! Available in both Setlists and Docs.');
    } catch (err) {
      alert('Failed to save setlist: ' + err.message);
    }
  };

  const handleLoadSetlist = (sl) => {
    setEditingSetlistId(sl.id);
    setSetlistTitle(sl.title || '');
    setTargetMinutes(sl.targetMinutes || 45);
    const validIds = (sl.songIds || []).filter((id) =>
      bandSongs.some((s) => s.id === id)
    );
    setSelectedSetlistSongIds(validIds);
    setPlayedSetlistIndices([]);
    setSongsSubView('setlists');
    setActiveTab('songs');
  };

  const handleNewBlankSetlist = () => {
    setEditingSetlistId(null);
    setSetlistTitle('');
    setTargetMinutes(45);
    setSelectedSetlistSongIds([]);
    setPlayedSetlistIndices([]);
  };

  const handleDeleteSavedSetlist = async (id, title) => {
    if (window.confirm(`Delete saved setlist "${title}"?`)) {
      await deleteDoc(doc(db, 'setlists', id));
      if (editingSetlistId === id) {
        handleNewBlankSetlist();
      }
    }
  };

  // --- DOC HANDLERS ---
  const bandDocs = documents.filter((d) => (d.bandId || 'dirty-pop') === effectiveBandId);

  const handleFileUpload = async (e) => {
    e.preventDefault();
    if (!uploadFile) return alert("Please select a file first.");
    setIsUploading(true);
    try {
      const fileRef = ref(storage, `bandDocs/${effectiveBandId}/${Date.now()}_${uploadFile.name}`);
      await uploadBytes(fileRef, uploadFile);
      const url = await getDownloadURL(fileRef);
      await addDoc(collection(db, 'documents'), {
        name: uploadFile.name,
        url,
        type: docType,
        bandId: effectiveBandId,
        uploadedBy: currentUser,
        uploadDate: new Date().toISOString()
      });
      setUploadFile(null);
      alert("Document uploaded safely!");
    } catch (error) {
      alert("Upload failed: " + error.message);
    }
    setIsUploading(false);
  };

  const deleteDocItem = async (id) => {
    if (window.confirm("Remove this document?")) await deleteDoc(doc(db, 'documents', id));
  };

  // --- STYLES ---
  const accent = currentBand.accent || '#b71c1c';
  const styles = {
    container: { backgroundColor: '#121212', color: '#e0e0e0', minHeight: '100vh', padding: '20px', fontFamily: 'Arial, sans-serif' },
    header: { borderBottom: `2px solid ${accent}`, paddingBottom: '12px', textTransform: 'uppercase', letterSpacing: '1.5px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' },
    navBar: { display: 'flex', gap: '8px', margin: '20px 0', overflowX: 'auto', paddingBottom: '5px' },
    navBtn: (isActive) => ({
      flex: '1 0 auto',
      minWidth: 'max-content',
      padding: '11px 12px',
      fontSize: '14px',
      cursor: 'pointer',
      backgroundColor: isActive ? accent : '#2c2c2c',
      color: '#fff',
      border: 'none',
      borderRadius: '5px',
      fontWeight: 'bold',
      whiteSpace: 'nowrap'
    }),
    form: { backgroundColor: '#1e1e1e', padding: '20px', borderRadius: '8px', marginBottom: '25px', border: '1px solid #333' },
    input: { display: 'block', width: '100%', padding: '10px', margin: '10px 0', backgroundColor: '#2c2c2c', color: '#fff', border: '1px solid #444', borderRadius: '4px', boxSizing: 'border-box' },
    inputGroup: { display: 'flex', gap: '10px', flexWrap: 'wrap' },
    flexInput: { flex: 1, minWidth: '130px', padding: '10px', margin: '10px 0', backgroundColor: '#2c2c2c', color: '#fff', border: '1px solid #444', borderRadius: '4px', boxSizing: 'border-box' },
    button: { backgroundColor: accent, color: '#fff', padding: '10px 20px', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', textTransform: 'uppercase', marginTop: '10px', width: '100%' },
    card: (borderColor) => ({ backgroundColor: '#1e1e1e', padding: '20px', borderRadius: '8px', marginBottom: '15px', borderLeft: `4px solid ${borderColor}`, position: 'relative' }),
    actionButton: { backgroundColor: 'transparent', color: '#ccc', border: '1px solid #444', padding: '5px 10px', borderRadius: '4px', cursor: 'pointer', fontSize: '0.8em' },
    badge: (status) => ({ padding: '5px 10px', borderRadius: '4px', fontSize: '0.85em', cursor: 'default', backgroundColor: status === 'Available' ? '#1b5e20' : status === 'Unavailable' ? '#b71c1c' : '#424242' }),
    banner: (bgColor, textColor) => ({ backgroundColor: bgColor, color: textColor, padding: '5px 10px', borderRadius: '4px', display: 'inline-block', fontWeight: 'bold', marginBottom: '12px', fontSize: '0.85em' })
  };

  // --- REUSABLE GIG CARD ---
  const renderGigCard = (gig) => {
    if (editingGigId === gig.id) {
      return (
        <div key={gig.id} style={styles.card(accent)}>
          <h3 style={{ marginTop: 0 }}>Edit Gig</h3>
          <div style={styles.inputGroup}>
            <input type="date" style={styles.flexInput} value={editFormData.date} onChange={(e) => setEditFormData({ ...editFormData, date: e.target.value })} />
            <input type="time" style={styles.flexInput} value={editFormData.startTime} onChange={(e) => setEditFormData({ ...editFormData, startTime: e.target.value })} />
          </div>
          <select style={styles.input} value={editFormData.venue} onChange={(e) => setEditFormData({ ...editFormData, venue: e.target.value })}>
            {popularVenues.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
          {editFormData.venue === "Other/Custom Venue..." && (
            <input type="text" style={styles.input} value={editFormData.customVenue} onChange={(e) => setEditFormData({ ...editFormData, customVenue: e.target.value })} />
          )}
          <input type="text" style={styles.input} value={editFormData.pay} onChange={(e) => setEditFormData({ ...editFormData, pay: e.target.value })} />
          <input type="text" style={styles.input} value={editFormData.details} onChange={(e) => setEditFormData({ ...editFormData, details: e.target.value })} />
          <div style={{ display: 'flex', gap: '10px', marginTop: '15px' }}>
            <button onClick={() => handleSaveEdit(gig.id)} style={{ ...styles.button, margin: 0, flex: 1, backgroundColor: '#1b5e20' }}>Save</button>
            <button onClick={() => setEditingGigId(null)} style={{ ...styles.button, margin: 0, flex: 1, backgroundColor: '#424242' }}>Cancel</button>
          </div>
        </div>
      );
    }

    const rosterToShow = requiredMembersForConfirmation;
    const allAvailable = isGigConfirmed(gig);
    const unavailableMembers = rosterToShow.filter((m) => gig.availability?.[m] === 'Unavailable');
    const pendingMembers = rosterToShow.filter((m) => !gig.availability?.[m] || gig.availability?.[m] === 'Pending');
    const needsDep = unavailableMembers.length > 0;
    const awaitingConfirmation = !allAvailable && !needsDep;
    const crossBandClashes = !gig.declined ? getCrossBandMemberClashes(gig.date, effectiveBandId) : [];

    const hasAddedToCalendar =
      Array.isArray(gig.addedToCalendarBy) && gig.addedToCalendarBy.includes(currentUser);

    const handleMarkAddedToCalendar = async () => {
      if (!gig.id || !currentUser) return;
      try {
        await updateDoc(doc(db, 'gigs', gig.id), {
          addedToCalendarBy: arrayUnion(currentUser)
        });
      } catch (err) {
        console.error('Failed to record calendar click:', err);
      }
    };

    let color = '#2196f3';
    if (allAvailable) color = '#1b5e20';
    if (needsDep) color = '#f57f17';
    if (gig.declined) color = '#b71c1c';

    return (
      <div key={gig.id} style={styles.card(color)}>
        {gig.declined && <div style={styles.banner('#b71c1c', '#fff')}>✕ DECLINED / ARCHIVED</div>}
        {!gig.declined && allAvailable && <div style={styles.banner('#1b5e20', '#fff')}>✓ CONFIRMED</div>}
        {!gig.declined && needsDep && <div style={styles.banner('#f57f17', '#000')}>⚠️ UNAVAILABLE: {unavailableMembers.join(', ')}</div>}
        {!gig.declined && awaitingConfirmation && <div style={styles.banner('#2196f3', '#fff')}>⏳ AWAITING CONFIRMATION: {pendingMembers.join(', ')}</div>}

        {crossBandClashes.length > 0 && (
          <div style={{ ...styles.banner('#6a1b9a', '#fff'), display: 'block' }}>
            ⚠️ CROSS-BAND CLASH: {crossBandClashes.map((c) => `${c.member} (${c.isConfirmed ? 'Confirmed' : 'Enquiry'} with ${c.otherBandName} @ ${c.venue})`).join(' • ')}
          </div>
        )}

        <h3 style={{ margin: '0 0 10px 0', fontSize: '1.4em', color: '#fff' }}>{gig.venue}</h3>
        <p style={{ color: '#aaa', margin: '0 0 15px 0' }}>
          📅 {new Date(gig.date).toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
          {gig.startTime && ` ⏰ ${gig.startTime}`}
        </p>
        {gig.pay && <p style={{ margin: '5px 0' }}>💰 <strong>Pay:</strong> {gig.pay}</p>}
        {gig.details && <p style={{ margin: '5px 0' }}>ℹ️ <strong>Details:</strong> {gig.details}</p>}

        {!gig.declined && !hasAddedToCalendar && (
          <div style={{ marginTop: '12px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                window.open(buildGoogleCalendarUrl(gig, currentBand.name), '_blank', 'noopener,noreferrer');
                handleMarkAddedToCalendar();
              }}
              style={{
                display: 'inline-block',
                padding: '6px 12px',
                backgroundColor: '#263238',
                color: '#80cbc4',
                border: '1px solid #455a64',
                borderRadius: '4px',
                cursor: 'pointer',
                fontSize: '0.85em',
                fontWeight: 'bold'
              }}
            >
              📅 Google Calendar
            </button>

            <button
              type="button"
              onClick={() => {
                downloadGigIcs(gig, currentBand.name);
                handleMarkAddedToCalendar();
              }}
              style={{
                display: 'inline-block',
                padding: '6px 12px',
                backgroundColor: '#263238',
                color: '#90caf9',
                border: '1px solid #455a64',
                borderRadius: '4px',
                cursor: 'pointer',
                fontSize: '0.85em',
                fontWeight: 'bold'
              }}
            >
              🍎 Apple / iPhone Calendar
            </button>
          </div>
        )}

        <div style={{ marginTop: '15px' }}>
          <strong>Band Availability:</strong>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '5px' }}>
            {rosterToShow.map((m) => {
              const status = gig.availability?.[m] || 'Pending';
              const memberClash = crossBandClashes.find((c) => c.member === m);
              return (
                <div key={m} style={styles.badge(status)}>
                  {m}: {status} {memberClash ? `(⚠️ ${memberClash.otherBandName})` : ''}
                </div>
              );
            })}
          </div>

          {activeTab === 'gigs' && gigsSubView === 'enquiries' && currentUser && (
            <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
              <button
                onClick={() => setAvailability(gig.id, 'Available')}
                style={{
                  flex: 1,
                  padding: '8px',
                  borderRadius: '4px',
                  border: '1px solid #1b5e20',
                  backgroundColor: gig.availability?.[currentUser] === 'Available' ? '#1b5e20' : 'transparent',
                  color: '#fff',
                  cursor: 'pointer',
                  fontWeight: 'bold'
                }}
              >
                ✓ I'm Available
              </button>
              <button
                onClick={() => setAvailability(gig.id, 'Unavailable')}
                style={{
                  flex: 1,
                  padding: '8px',
                  borderRadius: '4px',
                  border: '1px solid #b71c1c',
                  backgroundColor: gig.availability?.[currentUser] === 'Unavailable' ? '#b71c1c' : 'transparent',
                  color: '#fff',
                  cursor: 'pointer',
                  fontWeight: 'bold'
                }}
              >
                ✕ Unavailable
              </button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '15px', paddingTop: '12px', borderTop: '1px solid #333' }}>
          {activeTab === 'gigs' && gigsSubView === 'declined' && (
            <button
              style={{ ...styles.actionButton, color: '#4caf50', borderColor: '#4caf50' }}
              onClick={() => reinstateGig(gig.id)}
            >
              Reinstate
            </button>
          )}
          <button style={styles.actionButton} onClick={() => handleEditClick(gig)}>Edit</button>
          <button style={styles.actionButton} onClick={() => deleteGig(gig.id)}>
            {activeTab === 'gigs' && gigsSubView === 'enquiries' ? 'Decline' : 'Delete'}
          </button>
        </div>
      </div>
    );
  };

  // --- REUSABLE REHEARSAL CARD ---
  const renderRehearsalCard = (rehearsal, isPast = false) => {
    if (editingRehearsalId === rehearsal.id) {
      return (
        <div key={rehearsal.id} style={styles.card(accent)}>
          <h3 style={{ marginTop: 0 }}>Edit Rehearsal</h3>
          <div style={styles.inputGroup}>
            <input
              type="date"
              style={styles.flexInput}
              value={editRehearsalData.date}
              onChange={(e) => setEditRehearsalData({ ...editRehearsalData, date: e.target.value })}
            />
            <input
              type="time"
              style={styles.flexInput}
              value={editRehearsalData.startTime}
              onChange={(e) => setEditRehearsalData({ ...editRehearsalData, startTime: e.target.value })}
            />
          </div>
          <input
            type="text"
            placeholder="Location / Studio"
            style={styles.input}
            value={editRehearsalData.location}
            onChange={(e) => setEditRehearsalData({ ...editRehearsalData, location: e.target.value })}
          />
          <input
            type="text"
            placeholder="Notes (e.g., Run through new set)"
            style={styles.input}
            value={editRehearsalData.notes}
            onChange={(e) => setEditRehearsalData({ ...editRehearsalData, notes: e.target.value })}
          />
          <div style={{ display: 'flex', gap: '10px', marginTop: '15px' }}>
            <button onClick={() => handleSaveRehearsalEdit(rehearsal.id)} style={{ ...styles.button, margin: 0, flex: 1, backgroundColor: '#1b5e20' }}>Save</button>
            <button onClick={() => setEditingRehearsalId(null)} style={{ ...styles.button, margin: 0, flex: 1, backgroundColor: '#424242' }}>Cancel</button>
          </div>
        </div>
      );
    }

    const rosterToShow = requiredMembersForConfirmation;
    const allAvailable = rosterToShow.length > 0 && rosterToShow.every((m) => rehearsal.availability?.[m] === 'Available');
    const unavailableMembers = rosterToShow.filter((m) => rehearsal.availability?.[m] === 'Unavailable');
    const pendingMembers = rosterToShow.filter((m) => !rehearsal.availability?.[m] || rehearsal.availability?.[m] === 'Pending');
    const hasUnavailable = unavailableMembers.length > 0;

    const hasAddedToCalendar =
      Array.isArray(rehearsal.addedToCalendarBy) && rehearsal.addedToCalendarBy.includes(currentUser);

    const handleMarkRehearsalAddedToCalendar = async () => {
      if (!rehearsal.id || !currentUser) return;
      try {
        await updateDoc(doc(db, 'rehearsals', rehearsal.id), {
          addedToCalendarBy: arrayUnion(currentUser)
        });
      } catch (err) {
        console.error('Failed to record rehearsal calendar click:', err);
      }
    };

    let color = '#2196f3';
    if (allAvailable) color = '#1b5e20';
    if (hasUnavailable) color = '#f57f17';

    return (
      <div key={rehearsal.id} style={styles.card(color)}>
        {allAvailable && <div style={styles.banner('#1b5e20', '#fff')}>✓ REHEARSAL LOCKED IN 🎤</div>}
        {hasUnavailable && <div style={styles.banner('#f57f17', '#000')}>⚠️ UNAVAILABLE: {unavailableMembers.join(', ')}</div>}
        {!allAvailable && !hasUnavailable && (
          <div style={styles.banner('#2196f3', '#fff')}>⏳ AWAITING BAND: {pendingMembers.join(', ')}</div>
        )}

        <h3 style={{ margin: '0 0 10px 0', fontSize: '1.3em', color: '#fff' }}>{rehearsal.location}</h3>
        <p style={{ color: '#aaa', margin: '0 0 12px 0' }}>
          📅 {new Date(rehearsal.date).toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
          {rehearsal.startTime && ` ⏰ ${rehearsal.startTime}`}
        </p>
        {rehearsal.notes && <p style={{ margin: '5px 0' }}>📝 <strong>Notes:</strong> {rehearsal.notes}</p>}

        {!isPast && !hasAddedToCalendar && (
          <div style={{ marginTop: '12px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                window.open(buildRehearsalGoogleCalendarUrl(rehearsal, currentBand.name), '_blank', 'noopener,noreferrer');
                handleMarkRehearsalAddedToCalendar();
              }}
              style={{
                display: 'inline-block',
                padding: '6px 12px',
                backgroundColor: '#263238',
                color: '#80cbc4',
                border: '1px solid #455a64',
                borderRadius: '4px',
                cursor: 'pointer',
                fontSize: '0.85em',
                fontWeight: 'bold'
              }}
            >
              📅 Google Calendar
            </button>

            <button
              type="button"
              onClick={() => {
                downloadRehearsalIcs(rehearsal, currentBand.name);
                handleMarkRehearsalAddedToCalendar();
              }}
              style={{
                display: 'inline-block',
                padding: '6px 12px',
                backgroundColor: '#263238',
                color: '#90caf9',
                border: '1px solid #455a64',
                borderRadius: '4px',
                cursor: 'pointer',
                fontSize: '0.85em',
                fontWeight: 'bold'
              }}
            >
              🍎 Apple / iPhone Calendar
            </button>
          </div>
        )}

        <div style={{ marginTop: '15px' }}>
          <strong>Band Availability:</strong>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '5px' }}>
            {rosterToShow.map((m) => {
              const status = rehearsal.availability?.[m] || 'Pending';
              return (
                <div key={m} style={styles.badge(status)}>
                  {m}: {status}
                </div>
              );
            })}
          </div>

          {!isPast && currentUser && (
            <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
              <button
                onClick={() => setRehearsalAvailability(rehearsal.id, 'Available')}
                style={{
                  flex: 1,
                  padding: '8px',
                  borderRadius: '4px',
                  border: '1px solid #1b5e20',
                  backgroundColor: rehearsal.availability?.[currentUser] === 'Available' ? '#1b5e20' : 'transparent',
                  color: '#fff',
                  cursor: 'pointer',
                  fontWeight: 'bold'
                }}
              >
                ✓ I'm Available
              </button>
              <button
                onClick={() => setRehearsalAvailability(rehearsal.id, 'Unavailable')}
                style={{
                  flex: 1,
                  padding: '8px',
                  borderRadius: '4px',
                  border: '1px solid #b71c1c',
                  backgroundColor: rehearsal.availability?.[currentUser] === 'Unavailable' ? '#b71c1c' : 'transparent',
                  color: '#fff',
                  cursor: 'pointer',
                  fontWeight: 'bold'
                }}
              >
                ✕ Unavailable
              </button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '15px', paddingTop: '12px', borderTop: '1px solid #333' }}>
          <button style={styles.actionButton} onClick={() => handleEditRehearsalClick(rehearsal)}>Edit</button>
          <button style={styles.actionButton} onClick={() => deleteRehearsal(rehearsal.id)}>Delete</button>
        </div>
      </div>
    );
  };

  // --- PARTNER READ-ONLY VIEW ---
  if (isPartnerView) {
    return (
      <div style={styles.container}>
        <div style={{ ...styles.header, position: 'relative', minHeight: '90px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
            <img src={currentBand.logo} alt={currentBand.name} style={{ height: '70px', objectFit: 'contain' }} />
            <h2 style={{ margin: 0 }}>{currentBand.name}</h2>
          </div>
          <span style={{ fontSize: '0.9em', color: '#aaa' }}>Gig Diary</span>
        </div>

        <h2 style={{ marginTop: '30px' }}>Confirmed Gigs ({confirmedGigs.length})</h2>
        {confirmedGigs.length === 0 ? (
          <p style={{ color: '#aaa' }}>No confirmed gigs booked yet.</p>
        ) : (
          confirmedGigs.map((gig) => (
            <div key={gig.id} style={styles.card('#1b5e20')}>
              <h3 style={{ margin: '0 0 10px 0', fontSize: '1.4em', color: '#fff' }}>{gig.venue}</h3>
              <p style={{ color: '#aaa', margin: 0 }}>
                📅 {new Date(gig.date).toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                {gig.startTime && ` ⏰ ${gig.startTime}`}
              </p>
            </div>
          ))
        )}
      </div>
    );
  }

  if (authLoading) {
    return <div style={styles.container}><p style={{ color: '#aaa' }}>Loading...</p></div>;
  }

  // --- EMAIL/PASSWORD LOGIN & FIRST-TIME SETUP SCREEN ---
  if (!authUser) {
    return (
      <div style={styles.container}>
        <div style={{ maxWidth: '420px', margin: '50px auto', textAlign: 'center' }}>
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '16px', marginBottom: '15px', flexWrap: 'wrap' }}>
            <img src={dirtyPopLogo} alt="Dirty Pop" style={{ height: '95px', maxWidth: '140px', objectFit: 'contain' }} />
            <img src={cultFictionLogo} alt="Cult Fiction" style={{ height: '95px', maxWidth: '140px', objectFit: 'contain' }} />
            <img src={longPocketsLogo} alt="Long Pockets" style={{ height: '95px', maxWidth: '140px', objectFit: 'contain' }} />
          </div>
          <h1 style={{ color: '#fff', margin: '0 0 8px 0' }}>Dirty Pop &bull; Cult Fiction &bull; Long Pockets</h1>
          <p style={{ color: '#aaa', margin: '0 0 20px 0', fontSize: '0.9em' }}>
            {isFirstTimeSetup
              ? 'Create your password using your band roster email'
              : 'Sign in with your band account'}
          </p>

          <form onSubmit={handleAuthSubmit} style={{ ...styles.form, textAlign: 'left' }}>
            <label style={{ fontSize: '0.85em', color: '#aaa' }}>Email</label>
            <input
              type="email"
              style={styles.input}
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              placeholder="you@example.com"
              required
            />
            <label style={{ fontSize: '0.85em', color: '#aaa' }}>
              {isFirstTimeSetup ? 'Choose Password (min 6 characters)' : 'Password'}
            </label>
            <input
              type="password"
              style={styles.input}
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
            {isFirstTimeSetup && (
              <>
                <label style={{ fontSize: '0.85em', color: '#aaa' }}>Confirm Password</label>
                <input
                  type="password"
                  style={styles.input}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </>
            )}

            {loginError && (
              <p style={{ color: '#ef5350', fontSize: '0.85em', margin: '8px 0 0 0' }}>{loginError}</p>
            )}
            {loginMessage && (
              <p style={{ color: '#4caf50', fontSize: '0.85em', margin: '8px 0 0 0' }}>{loginMessage}</p>
            )}

            <button type="submit" style={styles.button}>
              {isFirstTimeSetup ? 'Set Password & Sign In' : 'Sign In'}
            </button>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '14px', flexWrap: 'wrap', gap: '8px' }}>
              <button
                type="button"
                onClick={() => {
                  setIsFirstTimeSetup(!isFirstTimeSetup);
                  setLoginError('');
                  setLoginMessage('');
                }}
                style={{ background: 'none', border: 'none', color: '#64b5f6', cursor: 'pointer', fontSize: '0.85em', padding: 0 }}
              >
                {isFirstTimeSetup ? '← Back to Sign In' : 'First time here? Set your password'}
              </button>

              {!isFirstTimeSetup && (
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  style={{ background: 'none', border: 'none', color: '#aaa', cursor: 'pointer', fontSize: '0.85em', padding: 0 }}
                >
                  Forgot password?
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    );
  }

  // --- SIGNED IN BUT NO BANDS ASSIGNED YET ---
  if (profiles.length > 0 && allowedBandIds.length === 0) {
    return (
      <div style={styles.container}>
        <div style={{ maxWidth: '460px', margin: '60px auto', textAlign: 'center', ...styles.form }}>
          <h2>No Band Assigned Yet</h2>
          <p style={{ color: '#aaa' }}>
            Your account (<strong>{authUser.email}</strong>) is signed in, but hasn't been ticked for a band in the Roster yet. Ask your band admin to assign your band(s).
          </p>
          <button style={styles.button} onClick={handleLogout}>Sign Out</button>
        </div>
      </div>
    );
  }

  // --- CROSS-BAND CLASH & BLACKOUT CHECKS ---
  const blackoutConflicts = blackouts.filter((b) => {
    const sDate = b.startDate || b.date;
    const eDate = b.endDate || b.date;
    return newGig.date && newGig.date >= sDate && newGig.date <= eDate;
  });

  const newGigCrossBandClashes = getCrossBandMemberClashes(newGig.date, effectiveBandId);

  const rehearsalBlackoutConflicts = blackouts.filter((b) => {
    const sDate = b.startDate || b.date;
    const eDate = b.endDate || b.date;
    return newRehearsal.date && newRehearsal.date >= sDate && newRehearsal.date <= eDate;
  });

  const gigsOnNewRehearsalDate = activeGigs.filter((g) => newRehearsal.date && g.date === newRehearsal.date);
  const newRehearsalCrossBandClashes = getCrossBandMemberClashes(newRehearsal.date, effectiveBandId);

  // --- SONGS & SETLIST BUILDER DATA ---
  const activeSongs = bandSongs.filter((s) => s.status === 'Active').sort((a, b) => a.title.localeCompare(b.title));
  const ideaSongs = bandSongs
    .filter((s) => s.status === 'Idea' || !s.status)
    .sort((a, b) => (b.votes?.length || 0) - (a.votes?.length || 0));

  const setlistItems = selectedSetlistSongIds
    .map((id) => bandSongs.find((s) => s.id === id))
    .filter(Boolean);

  const totalSetSeconds = setlistItems.reduce((sum, s) => sum + (Number(s.durationSec) || 0), 0);
  const targetSeconds = (Number(targetMinutes) || 0) * 60;
  const isOverTarget = targetSeconds > 0 && totalSetSeconds > targetSeconds;

  const activeLyricsSong = activeLyricsSongId ? songs.find((s) => s.id === activeLyricsSongId) : null;

  return (
    <div style={styles.container}>
      {/* FULL-SCREEN STAGE SETLIST VIEW */}
      {isSetlistFullscreen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            width: '100vw',
            height: '100vh',
            backgroundColor: '#000000',
            color: '#ffffff',
            zIndex: 1900,
            display: 'flex',
            flexDirection: 'column',
            boxSizing: 'border-box'
          }}
        >
          {/* STICKY TOP STAGE HEADER */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '10px 14px',
              backgroundColor: '#141414',
              borderBottom: `2px solid ${accent}`,
              gap: '8px',
              flexWrap: 'wrap'
            }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 'bold', fontSize: '1.15em', color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {currentBand.name} — {setlistTitle || 'Stage Setlist'}
              </div>
              <div style={{ fontSize: '0.8em', color: isOverTarget ? '#ef5350' : '#80cbc4', fontWeight: 'bold' }}>
                {setlistItems.length} songs • {formatSeconds(totalSetSeconds)} / {formatSeconds(targetSeconds)}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => setSetlistFontSize((s) => Math.max(18, s - 2))}
                style={{ ...styles.actionButton, padding: '7px 10px', color: '#fff', fontWeight: 'bold' }}
                title="Smaller text"
              >
                A-
              </button>
              <button
                type="button"
                onClick={() => setSetlistFontSize((s) => Math.min(38, s + 2))}
                style={{ ...styles.actionButton, padding: '7px 10px', color: '#fff', fontWeight: 'bold' }}
                title="Larger text"
              >
                A+
              </button>
              {playedSetlistIndices.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPlayedSetlistIndices([])}
                  style={{ ...styles.actionButton, padding: '7px 10px', color: '#aaa' }}
                  title="Reset played ticks"
                >
                  ↺ Reset
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsSetlistFullscreen(false)}
                style={{
                  ...styles.actionButton,
                  padding: '7px 13px',
                  backgroundColor: '#b71c1c',
                  borderColor: '#b71c1c',
                  color: '#fff',
                  fontWeight: 'bold'
                }}
              >
                ✕ Close
              </button>
            </div>
          </div>

          {/* SCROLLABLE STAGE RUNNING ORDER */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '14px 16px 80px 16px',
              maxWidth: '860px',
              width: '100%',
              margin: '0 auto',
              boxSizing: 'border-box'
            }}
          >
            {setlistItems.length === 0 ? (
              <p style={{ color: '#aaa', textAlign: 'center', marginTop: '40px' }}>
                No songs in this setlist yet.
              </p>
            ) : (
              setlistItems.map((song, idx) => {
                const isPlayed = playedSetlistIndices.includes(idx);
                const hasLyricsOrChords = Boolean(song.lyrics && song.lyrics.trim());

                return (
                  <div
                    key={`stage-${song.id}-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '14px 14px',
                      marginBottom: '10px',
                      borderRadius: '8px',
                      backgroundColor: isPlayed ? '#111111' : '#1b1b1b',
                      borderLeft: `5px solid ${isPlayed ? '#424242' : accent}`,
                      opacity: isPlayed ? 0.5 : 1,
                      gap: '12px'
                    }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setPlayedSetlistIndices((prev) =>
                          prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
                        )
                      }
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '50%',
                        border: `2px solid ${isPlayed ? '#4caf50' : '#666'}`,
                        backgroundColor: isPlayed ? '#1b5e20' : 'transparent',
                        color: '#fff',
                        fontWeight: 'bold',
                        fontSize: '1rem',
                        cursor: 'pointer',
                        flexShrink: 0
                      }}
                      title={isPlayed ? 'Mark unplayed' : 'Mark played'}
                    >
                      {isPlayed ? '✓' : idx + 1}
                    </button>

                    <div
                      onClick={() => handleOpenLyricsModal(song)}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        cursor: 'pointer'
                      }}
                    >
                      <div
                        style={{
                          fontSize: `${setlistFontSize}px`,
                          fontWeight: 'bold',
                          color: '#ffffff',
                          textDecoration: isPlayed ? 'line-through' : 'none',
                          lineHeight: 1.25
                        }}
                      >
                        {song.title}
                      </div>

                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '4px' }}>
                        {song.capo > 0 && (
                          <span style={{ fontSize: '0.8em', backgroundColor: '#d97706', color: '#000', padding: '1px 7px', borderRadius: '4px', fontWeight: 'bold' }}>
                            Capo {song.capo}
                          </span>
                        )}
                        {song.transposeSteps !== 0 && song.transposeSteps !== undefined && (
                          <span style={{ fontSize: '0.8em', backgroundColor: '#263238', color: '#80cbc4', padding: '1px 7px', borderRadius: '4px', fontWeight: 'bold' }}>
                            Key {song.transposeSteps > 0 ? `+${song.transposeSteps}` : song.transposeSteps}
                          </span>
                        )}
                        {song.durationSec > 0 && (
                          <span style={{ fontSize: '0.82em', color: '#aaa' }}>
                            {formatSeconds(song.durationSec)}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleOpenLyricsModal(song)}
                      style={{
                        ...styles.actionButton,
                        padding: '10px 12px',
                        backgroundColor: hasLyricsOrChords ? '#311b92' : '#263238',
                        borderColor: hasLyricsOrChords ? '#673ab7' : '#455a64',
                        color: '#fff',
                        fontWeight: 'bold',
                        flexShrink: 0
                      }}
                    >
                      {hasLyricsOrChords ? '🎸 Open' : '+ Lyrics'}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* FULL-SCREEN STAGE LYRICS, CHORDS & KEY TELEPROMPTER */}
      {activeLyricsSong && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            width: '100vw',
            height: '100vh',
            backgroundColor: '#000000',
            color: '#ffffff',
            zIndex: 2000,
            display: 'flex',
            flexDirection: 'column',
            boxSizing: 'border-box'
          }}
        >
          {/* SLIM SINGLE-ROW TOP BAR */}
          {!isStageFullscreen && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '8px 12px',
                backgroundColor: '#141414',
                borderBottom: `2px solid ${accent}`,
                gap: '8px'
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 'bold', fontSize: '1.05em', color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {activeLyricsSong.title}
                </div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '0.75em', color: '#aaa' }}>
                  {activeLyricsSong.artist && <span>{activeLyricsSong.artist}</span>}
                  {capoDraft > 0 && (
                    <span style={{ backgroundColor: '#d97706', color: '#000', padding: '0 5px', borderRadius: '3px', fontWeight: 'bold' }}>
                      Capo {capoDraft}
                    </span>
                  )}
                  {transposeSteps !== 0 && (
                    <span style={{ backgroundColor: '#263238', color: '#80cbc4', padding: '0 5px', borderRadius: '3px', fontWeight: 'bold' }}>
                      {transposeSteps > 0 ? `+${transposeSteps}` : transposeSteps} st
                    </span>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexShrink: 0 }}>
                {!isEditingLyrics && activeLyricsSong.lyrics && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !isAutoScrolling;
                        setIsAutoScrolling(next);
                        if (next) setShowTeleprompterControls(false);
                      }}
                      style={{
                        ...styles.actionButton,
                        padding: '7px 12px',
                        backgroundColor: isAutoScrolling ? '#f57f17' : '#1b5e20',
                        borderColor: isAutoScrolling ? '#f57f17' : '#1b5e20',
                        color: isAutoScrolling ? '#000' : '#fff',
                        fontWeight: 'bold'
                      }}
                    >
                      {isAutoScrolling ? '⏸️' : '▶️'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowTeleprompterControls((prev) => !prev)}
                      style={{
                        ...styles.actionButton,
                        padding: '7px 10px',
                        backgroundColor: showTeleprompterControls ? '#333' : 'transparent',
                        color: '#fff',
                        fontWeight: 'bold'
                      }}
                      title="Show or hide chords, key, speed & edit controls"
                    >
                      ⚙️ {showTeleprompterControls ? 'Hide' : 'Tools'}
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleStageFullscreen}
                      style={{
                        ...styles.actionButton,
                        padding: '7px 10px',
                        backgroundColor: '#263238',
                        borderColor: '#455a64',
                        color: '#80cbc4',
                        fontWeight: 'bold'
                      }}
                      title="Max Full-Screen Stage View"
                    >
                      ⛶ Stage
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={handleCloseLyricsModal}
                  style={{
                    ...styles.actionButton,
                    padding: '7px 11px',
                    backgroundColor: '#b71c1c',
                    borderColor: '#b71c1c',
                    color: '#fff',
                    fontWeight: 'bold'
                  }}
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {/* COLLAPSIBLE TOOLS DRAWER */}
          {!isStageFullscreen && !isEditingLyrics && showTeleprompterControls && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                padding: '8px 12px',
                backgroundColor: '#1b1b1b',
                borderBottom: '1px solid #333',
                gap: '8px'
              }}
            >
              {/* ROW 1: CHORDS, FONT SIZE, TOP, EDIT */}
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setShowChords((prev) => !prev)}
                  style={{
                    ...styles.actionButton,
                    padding: '6px 10px',
                    backgroundColor: showChords ? '#d97706' : 'transparent',
                    borderColor: '#d97706',
                    color: showChords ? '#000' : '#fff',
                    fontWeight: 'bold'
                  }}
                >
                  🎸 {showChords ? 'Chords ON' : 'Chords OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setLyricsFontSize((s) => Math.max(16, s - 2))}
                  style={{ ...styles.actionButton, padding: '6px 9px', color: '#fff', fontWeight: 'bold' }}
                >
                  A-
                </button>
                <button
                  type="button"
                  onClick={() => setLyricsFontSize((s) => Math.min(36, s + 2))}
                  style={{ ...styles.actionButton, padding: '6px 9px', color: '#fff', fontWeight: 'bold' }}
                >
                  A+
                </button>
                <button
                  type="button"
                  onClick={handleResetScrollTop}
                  style={{ ...styles.actionButton, padding: '6px 9px', color: '#fff' }}
                >
                  ↺ Top
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsAutoScrolling(false);
                    setIsEditingLyrics(true);
                  }}
                  style={{ ...styles.actionButton, padding: '6px 10px', color: '#fff' }}
                >
                  ✎ Edit
                </button>
              </div>

              {/* ROW 2: SCROLL SPEED */}
              {activeLyricsSong.lyrics && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '0.78em', color: '#aaa' }}>Speed:</span>
                  <button
                    type="button"
                    onClick={() => setScrollSpeed((sp) => Math.max(5, sp - 5))}
                    style={{ ...styles.actionButton, padding: '4px 9px', color: '#fff', fontWeight: 'bold' }}
                  >
                    −
                  </button>
                  <input
                    type="range"
                    min="5"
                    max="120"
                    step="1"
                    value={scrollSpeed}
                    onChange={(e) => setScrollSpeed(Number(e.target.value))}
                    style={{ flex: 1, maxWidth: '160px', accentColor: accent, cursor: 'pointer' }}
                    aria-label="Scroll Speed"
                  />
                  <button
                    type="button"
                    onClick={() => setScrollSpeed((sp) => Math.min(120, sp + 5))}
                    style={{ ...styles.actionButton, padding: '4px 9px', color: '#fff', fontWeight: 'bold' }}
                  >
                    +
                  </button>
                  <span style={{ fontSize: '0.78em', color: '#aaa', minWidth: '48px' }}>{scrollSpeed} px/s</span>
                  <button
                    type="button"
                    onClick={() => handleSaveSongScrollSpeed(activeLyricsSong)}
                    style={{ ...styles.actionButton, padding: '4px 8px', backgroundColor: '#263238', color: '#80cbc4', fontWeight: 'bold' }}
                  >
                    💾
                  </button>
                </div>
              )}

              {/* ROW 3: KEY TRANSPOSE & CAPO */}
              {activeLyricsSong.lyrics && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.78em', color: '#fbbf24', fontWeight: 'bold' }}>Key:</span>
                  <button
                    type="button"
                    onClick={() => setTransposeSteps((t) => (t <= -11 ? 0 : t - 1))}
                    style={{ ...styles.actionButton, padding: '4px 9px', color: '#fff', fontWeight: 'bold' }}
                  >
                    −1
                  </button>
                  <span style={{ fontSize: '0.82em', color: '#fff', fontWeight: 'bold', minWidth: '40px', textAlign: 'center' }}>
                    {transposeSteps > 0 ? `+${transposeSteps}` : transposeSteps} st
                  </span>
                  <button
                    type="button"
                    onClick={() => setTransposeSteps((t) => (t >= 11 ? 0 : t + 1))}
                    style={{ ...styles.actionButton, padding: '4px 9px', color: '#fff', fontWeight: 'bold' }}
                  >
                    +1
                  </button>

                  <label style={{ fontSize: '0.78em', color: '#aaa', marginLeft: '4px' }}>Capo:</label>
                  <select
                    value={capoDraft}
                    onChange={(e) => setCapoDraft(Number(e.target.value))}
                    style={{
                      backgroundColor: '#2c2c2c',
                      color: '#fff',
                      border: '1px solid #444',
                      borderRadius: '4px',
                      padding: '4px 6px',
                      fontSize: '0.8em'
                    }}
                  >
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((fret) => (
                      <option key={fret} value={fret}>
                        {fret === 0 ? 'None' : `Fret ${fret}`}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => handleSaveSongKeyAndCapo(activeLyricsSong)}
                    style={{ ...styles.actionButton, padding: '4px 8px', backgroundColor: '#263238', color: '#fbbf24', fontWeight: 'bold' }}
                  >
                    💾 Key
                  </button>
                </div>
              )}
            </div>
          )}

          {/* FLOATING STAGE CONTROLS WHEN IN MAX FULL-SCREEN MODE */}
          {isStageFullscreen && !isEditingLyrics && (
            <div
              style={{
                position: 'fixed',
                bottom: '18px',
                right: '18px',
                zIndex: 2100,
                display: 'flex',
                gap: '8px',
                backgroundColor: 'rgba(20, 20, 20, 0.85)',
                padding: '8px 10px',
                borderRadius: '30px',
                border: '1px solid #444'
              }}
            >
              <button
                type="button"
                onClick={() => setIsAutoScrolling((prev) => !prev)}
                style={{
                  border: 'none',
                  borderRadius: '20px',
                  padding: '8px 14px',
                  backgroundColor: isAutoScrolling ? '#f57f17' : '#1b5e20',
                  color: isAutoScrolling ? '#000' : '#fff',
                  fontWeight: 'bold',
                  cursor: 'pointer'
                }}
              >
                {isAutoScrolling ? '⏸️ Pause' : '▶️ Scroll'}
              </button>
              <button
                type="button"
                onClick={handleResetScrollTop}
                style={{
                  border: '1px solid #555',
                  borderRadius: '20px',
                  padding: '8px 12px',
                  backgroundColor: 'transparent',
                  color: '#fff',
                  fontWeight: 'bold',
                  cursor: 'pointer'
                }}
              >
                ↺
              </button>
              <button
                type="button"
                onClick={handleToggleStageFullscreen}
                style={{
                  border: '1px solid #555',
                  borderRadius: '20px',
                  padding: '8px 12px',
                  backgroundColor: '#263238',
                  color: '#80cbc4',
                  fontWeight: 'bold',
                  cursor: 'pointer'
                }}
              >
                ✕ Exit Full
              </button>
            </div>
          )}

          {/* FULL-SCREEN LYRICS & CHORD EDITOR / READER BODY */}
          {isEditingLyrics ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '14px', overflow: 'hidden' }}>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px', alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={handleConvertPastedChords}
                  style={{
                    ...styles.actionButton,
                    padding: '6px 10px',
                    backgroundColor: '#d97706',
                    borderColor: '#d97706',
                    color: '#000',
                    fontWeight: 'bold'
                  }}
                >
                  🪄 Convert Chords-Above-Lyrics
                </button>
                <button
                  type="button"
                  onClick={() => handleRefetchSingleSongLyrics(activeLyricsSong)}
                  disabled={isFetchingLyrics}
                  style={{
                    ...styles.actionButton,
                    padding: '6px 10px',
                    backgroundColor: '#00838f',
                    borderColor: '#00838f',
                    color: '#fff',
                    fontWeight: 'bold'
                  }}
                >
                  {isFetchingLyrics ? '⏳...' : '🔄 Auto-Fetch Lyrics'}
                </button>
              </div>

              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
                {['C', 'D', 'Dm', 'E', 'Em', 'F', 'G', 'A', 'Am', 'Bm'].map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => handleInsertChordToken(ch)}
                    style={{
                      ...styles.actionButton,
                      padding: '4px 9px',
                      backgroundColor: '#263238',
                      borderColor: '#455a64',
                      color: '#fbbf24',
                      fontWeight: 'bold'
                    }}
                  >
                    + [{ch}]
                  </button>
                ))}
              </div>

              <textarea
                ref={lyricsTextareaRef}
                value={lyricsDraft}
                onChange={(e) => setLyricsDraft(e.target.value)}
                placeholder="Paste lyrics + chords from Ultimate Guitar here, then click Convert Chords-Above-Lyrics..."
                style={{
                  ...styles.input,
                  flex: 1,
                  margin: 0,
                  resize: 'none',
                  fontFamily: 'monospace',
                  fontSize: '1.05rem',
                  lineHeight: 1.6,
                  backgroundColor: '#111',
                  color: '#fff'
                }}
              />
              <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
                <button
                  type="button"
                  onClick={async () => {
                    await handleSaveLyrics();
                    setIsEditingLyrics(false);
                  }}
                  style={{ ...styles.button, margin: 0, flex: 1, backgroundColor: '#1b5e20', padding: '12px' }}
                >
                  💾 Save
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingLyrics(false)}
                  style={{ ...styles.button, margin: 0, flex: 1, backgroundColor: '#424242', padding: '12px' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div
              ref={lyricsContainerRef}
              style={{
                flex: 1,
                overflowY: 'auto',
                padding: '16px 16px 140px 16px',
                maxWidth: '860px',
                width: '100%',
                margin: '0 auto',
                boxSizing: 'border-box'
              }}
            >
              {activeLyricsSong.lyrics ? (
                renderChordProLyrics(activeLyricsSong.lyrics, transposeSteps, showChords, lyricsFontSize)
              ) : (
                <div style={{ textAlign: 'center', marginTop: '60px', color: '#aaa' }}>
                  <p style={{ fontSize: '1.1em', marginBottom: '16px' }}>No lyrics or chords saved for this song yet.</p>
                  <button
                    type="button"
                    onClick={() => setIsEditingLyrics(true)}
                    style={{ ...styles.button, width: 'auto', padding: '12px 24px' }}
                  >
                    + Add Chords & Lyrics
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* HEADER + BAND SWITCHER + ONLINE/SYNC STATUS */}
      <div style={styles.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '15px', flexWrap: 'wrap' }}>
          <img src={currentBand.logo} alt={currentBand.name} style={{ height: '65px', objectFit: 'contain' }} />
          <div>
            <div style={{ fontSize: '1.2em', fontWeight: 'bold', color: '#fff' }}>{currentBand.name}</div>
            {allowedBandIds.length > 1 && (
              <div style={{ display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
                {BANDS.filter((b) => allowedBandIds.includes(b.id)).map((b) => (
                  <button
                    key={b.id}
                    onClick={() => handleSelectBand(b.id)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '4px',
                      border: `1px solid ${b.accent}`,
                      backgroundColor: effectiveBandId === b.id ? b.accent : 'transparent',
                      color: '#fff',
                      cursor: 'pointer',
                      fontSize: '0.75em',
                      fontWeight: 'bold'
                    }}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', textTransform: 'none', letterSpacing: 'normal' }}>
          <span
            style={{
              padding: '3px 8px',
              borderRadius: '12px',
              fontSize: '0.75em',
              fontWeight: 'bold',
              backgroundColor: isOnline ? 'rgba(27, 94, 32, 0.35)' : 'rgba(230, 81, 0, 0.45)',
              color: isOnline ? '#81c784' : '#ffb74d',
              border: `1px solid ${isOnline ? '#2e7d32' : '#ef6c00'}`
            }}
            title={isOnline ? 'Connected & syncing live' : 'No signal — running from offline stage cache'}
          >
            {isOnline
              ? `🟢 Online (${APP_VERSION}${lastSyncedAt ? ` • Synced ${lastSyncedAt}` : ''})`
              : `🟠 Offline Cache (${APP_VERSION}${lastSyncedAt ? ` • Synced ${lastSyncedAt}` : ''})`}
          </span>
          <span style={{ fontSize: '0.85em' }}><strong>{currentUser}</strong></span>
          <button style={styles.actionButton} onClick={handleLogout}>Sign Out</button>
        </div>
      </div>

      {/* NEW APP VERSION BANNER */}
      {updateAvailable && (
        <div
          style={{
            backgroundColor: '#0277bd',
            color: '#fff',
            padding: '10px 14px',
            borderRadius: '6px',
            marginTop: '14px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            fontWeight: 'bold',
            fontSize: '0.9em'
          }}
        >
          <span>🔄 A newer version of the app is ready!</span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              backgroundColor: '#fff',
              color: '#0277bd',
              border: 'none',
              padding: '6px 12px',
              borderRadius: '4px',
              fontWeight: 'bold',
              cursor: 'pointer'
            }}
          >
            Update Now
          </button>
        </div>
      )}

      {/* COMPACT 6-TAB NAVIGATION */}
      <div style={styles.navBar}>
        <button style={styles.navBtn(activeTab === 'gigs')} onClick={() => navigateTab('gigs')}>
          🎸 Gigs ({confirmedGigs.length})
        </button>
        <button style={styles.navBtn(activeTab === 'rehearsals')} onClick={() => navigateTab('rehearsals')}>
          🎤 Rehearsals ({upcomingRehearsals.length})
        </button>
        <button style={styles.navBtn(activeTab === 'calendar')} onClick={() => navigateTab('calendar')}>
          📅 Calendar
        </button>
        <button style={styles.navBtn(activeTab === 'songs')} onClick={() => navigateTab('songs')}>
          🎵 Setlist
        </button>
        <button style={styles.navBtn(activeTab === 'docs')} onClick={() => navigateTab('docs')}>
          📄 Docs
        </button>
        <button style={styles.navBtn(activeTab === 'roster')} onClick={() => navigateTab('roster')}>
          👥 Roster
        </button>
      </div>

      {/* VIEW: GIGS (CONSOLIDATED SUB-VIEWS: ENQUIRIES, CONFIRMED, PAST, DECLINED) */}
      {activeTab === 'gigs' && (
        <>
          <div style={{ display: 'flex', gap: '8px', marginBottom: '20px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setGigsSubView('enquiries')}
              style={{
                flex: 1,
                minWidth: '125px',
                padding: '10px',
                borderRadius: '6px',
                border: gigsSubView === 'enquiries' ? `2px solid ${accent}` : '1px solid #444',
                backgroundColor: gigsSubView === 'enquiries' ? accent : '#1e1e1e',
                color: '#fff',
                fontWeight: 'bold',
                fontSize: '0.88em',
                cursor: 'pointer'
              }}
            >
              ⏳ Enquiries ({enquiryGigs.length})
            </button>
            <button
              type="button"
              onClick={() => setGigsSubView('confirmed')}
              style={{
                flex: 1,
                minWidth: '125px',
                padding: '10px',
                borderRadius: '6px',
                border: gigsSubView === 'confirmed' ? `2px solid ${accent}` : '1px solid #444',
                backgroundColor: gigsSubView === 'confirmed' ? accent : '#1e1e1e',
                color: '#fff',
                fontWeight: 'bold',
                fontSize: '0.88em',
                cursor: 'pointer'
              }}
            >
              ✅ Confirmed ({confirmedGigs.length})
            </button>
            <button
              type="button"
              onClick={() => setGigsSubView('past')}
              style={{
                flex: 1,
                minWidth: '105px',
                padding: '10px',
                borderRadius: '6px',
                border: gigsSubView === 'past' ? `2px solid ${accent}` : '1px solid #444',
                backgroundColor: gigsSubView === 'past' ? accent : '#1e1e1e',
                color: '#fff',
                fontWeight: 'bold',
                fontSize: '0.88em',
                cursor: 'pointer'
              }}
            >
              🕰️ Past ({pastGigs.length})
            </button>
            <button
              type="button"
              onClick={() => setGigsSubView('declined')}
              style={{
                flex: 1,
                minWidth: '115px',
                padding: '10px',
                borderRadius: '6px',
                border: gigsSubView === 'declined' ? `2px solid ${accent}` : '1px solid #444',
                backgroundColor: gigsSubView === 'declined' ? accent : '#1e1e1e',
                color: '#fff',
                fontWeight: 'bold',
                fontSize: '0.88em',
                cursor: 'pointer'
              }}
            >
              ❌ Declined ({declinedGigs.length})
            </button>
          </div>

          {gigsSubView === 'enquiries' && (
            <>
              <div style={styles.form}>
                <h3>Add New Gig Enquiry ({currentBand.name})</h3>
                <form onSubmit={handleAddGig}>
                  <div style={styles.inputGroup}>
                    <input type="date" style={styles.flexInput} value={newGig.date} onChange={(e) => setNewGig({ ...newGig, date: e.target.value })} required />
                    <input type="time" style={styles.flexInput} value={newGig.startTime} onChange={(e) => setNewGig({ ...newGig, startTime: e.target.value })} />
                  </div>

                  {blackoutConflicts.length > 0 && (
                    <div style={{ backgroundColor: '#f57f17', color: '#000', padding: '10px', borderRadius: '4px', marginTop: '5px', fontWeight: 'bold', fontSize: '0.9em' }}>
                      ⚠️ Blackout on this date: {blackoutConflicts.map((b) => `${b.member}${b.reason ? ` (${b.reason})` : ''}`).join(', ')}
                    </div>
                  )}

                  {newGigCrossBandClashes.length > 0 && (
                    <div style={{ backgroundColor: '#6a1b9a', color: '#fff', padding: '10px', borderRadius: '4px', marginTop: '5px', fontWeight: 'bold', fontSize: '0.9em' }}>
                      ⚠️ Cross-Band Clash: {newGigCrossBandClashes.map((c) => `${c.member} is already ${c.isConfirmed ? 'confirmed' : 'in enquiries'} with ${c.otherBandName} (${c.venue})`).join(' • ')}
                    </div>
                  )}

                  <select style={styles.input} value={newGig.venue} onChange={(e) => setNewGig({ ...newGig, venue: e.target.value })} required>
                    <option value="" disabled>Select a venue...</option>
                    {popularVenues.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                  {newGig.venue === "Other/Custom Venue..." && (
                    <input type="text" placeholder="Custom Venue Name" style={styles.input} value={newGig.customVenue} onChange={(e) => setNewGig({ ...newGig, customVenue: e.target.value })} required />
                  )}
                  <input type="text" placeholder="Pay (e.g., £300)" style={styles.input} value={newGig.pay} onChange={(e) => setNewGig({ ...newGig, pay: e.target.value })} />
                  <input type="text" placeholder="Details (e.g., Load in at 6pm)" style={styles.input} value={newGig.details} onChange={(e) => setNewGig({ ...newGig, details: e.target.value })} />
                  <button type="submit" style={styles.button}>Add Gig &amp; Notify Band</button>
                </form>
              </div>

              <h2>Gig Enquiries ({enquiryGigs.length})</h2>
              {enquiryGigs.length === 0 ? <p style={{ color: '#aaa' }}>No pending gig enquiries.</p> : null}
              {enquiryGigs.map(renderGigCard)}
            </>
          )}

          {gigsSubView === 'confirmed' && (
            <>
              <h2>Confirmed Gigs ({confirmedGigs.length})</h2>
              {confirmedGigs.length === 0 ? <p style={{ color: '#aaa' }}>No confirmed gigs yet.</p> : null}
              {confirmedGigs.map(renderGigCard)}
            </>
          )}

          {gigsSubView === 'past' && (
            <>
              <h2>Past Gigs ({pastGigs.length})</h2>
              {pastGigs.length === 0 ? <p style={{ color: '#aaa' }}>No past gigs recorded yet.</p> : null}
              {pastGigs.map(renderGigCard)}
            </>
          )}

          {gigsSubView === 'declined' && (
            <>
              <h2>Declined Gigs ({declinedGigs.length})</h2>
              {declinedGigs.length === 0 ? <p style={{ color: '#aaa' }}>No declined gigs archived yet.</p> : null}
              {declinedGigs.map(renderGigCard)}
            </>
          )}
        </>
      )}

      {/* VIEW: REHEARSALS */}
      {activeTab === 'rehearsals' && (
        <>
          {/* REHEARSAL AVAILABILITY POLL CREATOR */}
          <div style={styles.form}>
            <h3>🗓️ Find a Rehearsal Slot (Send Your Free Times)</h3>
            <p style={{ fontSize: '0.88em', color: '#aaa', marginTop: 0 }}>
              Pick a week and let everyone enter the days and time windows they can make—the app calculates the exact overlap.
            </p>
            <form onSubmit={handleCreateRehearsalPoll}>
              <div style={styles.inputGroup}>
                <div style={{ flex: 1, minWidth: '180px' }}>
                  <label style={{ fontSize: '0.8em', color: '#888' }}>Any Date in Target Week</label>
                  <input
                    type="date"
                    style={styles.input}
                    value={newPollWeekDate}
                    onChange={(e) => setNewPollWeekDate(e.target.value)}
                    required
                  />
                </div>
                <div style={{ flex: 2, minWidth: '220px' }}>
                  <label style={{ fontSize: '0.8em', color: '#888' }}>Notes / Focus (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g., Set run-through / new songs"
                    style={styles.input}
                    value={newPollNotes}
                    onChange={(e) => setNewPollNotes(e.target.value)}
                  />
                </div>
              </div>
              <button type="submit" style={{ ...styles.button, backgroundColor: '#0277bd' }}>
                Start Weekly Availability Poll
              </button>
            </form>
          </div>

          {/* ACTIVE REHEARSAL AVAILABILITY POLLS */}
          {bandRehearsalPolls.map((poll) => {
            const weekDays = getWeekDays(poll.weekStart);
            const myResponses = poll.responses?.[currentUser] || {};
            const membersForPoll = requiredMembersForConfirmation;
            const respondedMembers = membersForPoll.filter(
              (m) => poll.responses && Object.prototype.hasOwnProperty.call(poll.responses, m)
            );

            const daySummaries = weekDays.map((dateStr) => {
              const availableEntries = membersForPoll
                .map((member) => ({ member, slot: poll.responses?.[member]?.[dateStr] || null }))
                .filter((entry) => entry.slot && entry.slot.from && entry.slot.to);

              const missingMembers = membersForPoll.filter(
                (member) => !poll.responses?.[member]?.[dateStr]
              );

              let overlapFrom = null;
              let overlapTo = null;
              let overlapMins = 0;

              if (availableEntries.length >= 2) {
                const startMins = Math.max(...availableEntries.map((e) => timeToMinutes(e.slot.from) ?? 0));
                const endMins = Math.min(...availableEntries.map((e) => timeToMinutes(e.slot.to) ?? 0));
                if (endMins > startMins) {
                  overlapFrom = minutesToTime(startMins);
                  overlapTo = minutesToTime(endMins);
                  overlapMins = endMins - startMins;
                }
              } else if (availableEntries.length === 1 && membersForPoll.length === 1) {
                overlapFrom = availableEntries[0].slot.from;
                overlapTo = availableEntries[0].slot.to;
                overlapMins = (timeToMinutes(overlapTo) ?? 0) - (timeToMinutes(overlapFrom) ?? 0);
              }

              const isFullBandMatch =
                membersForPoll.length > 0 &&
                availableEntries.length === membersForPoll.length &&
                overlapMins >= 30;

              const gigClash = activeGigs.find((g) => g.date === dateStr);
              const crossBandClash = getCrossBandMemberClashes(dateStr, effectiveBandId);
              const blackoutClash = blackouts.filter((b) => {
                const sDate = b.startDate || b.date;
                const eDate = b.endDate || b.date;
                return dateStr >= sDate && dateStr <= eDate;
              });

              return {
                dateStr,
                availableEntries,
                missingMembers,
                overlapFrom,
                overlapTo,
                overlapMins,
                isFullBandMatch,
                gigClash,
                crossBandClash,
                blackoutClash
              };
            });

            return (
              <div key={poll.id} style={styles.card(poll.status === 'booked' ? '#1b5e20' : '#0277bd')}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
                  <div>
                    <div style={styles.banner(poll.status === 'booked' ? '#1b5e20' : '#0277bd', '#fff')}>
                      {poll.status === 'booked'
                        ? `✓ BOOKED (${new Date(poll.bookedDate).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} • ${poll.bookedTime})`
                        : `📊 AVAILABILITY POLL (${respondedMembers.length}/${membersForPoll.length} Replied)`}
                    </div>
                    <h3 style={{ margin: '0 0 4px 0', color: '#fff' }}>
                      Week Commencing {new Date(poll.weekStart).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' })}
                    </h3>
                    {poll.notes && <p style={{ margin: '0 0 10px 0', fontSize: '0.88em', color: '#aaa' }}>📝 {poll.notes}</p>}
                  </div>
                  <button
                    type="button"
                    style={{ ...styles.actionButton, color: '#ef5350' }}
                    onClick={() => handleDeleteRehearsalPoll(poll.id)}
                  >
                    Delete Poll
                  </button>
                </div>

                {/* YOUR FREE WINDOWS FOR THIS WEEK */}
                <div style={{ backgroundColor: '#151515', padding: '12px', borderRadius: '6px', marginTop: '10px', border: '1px solid #333' }}>
                  <strong style={{ fontSize: '0.9em', color: '#80cbc4' }}>
                    Your Free Days &amp; Times ({currentUser}):
                  </strong>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
                    {daySummaries.map(({ dateStr, gigClash, crossBandClash, blackoutClash }) => {
                      const mySlot = myResponses[dateStr];
                      const isChecked = Boolean(mySlot);

                      return (
                        <div
                          key={dateStr}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: '8px',
                            padding: '8px 10px',
                            borderRadius: '5px',
                            backgroundColor: isChecked ? '#1e2b24' : '#222',
                            border: isChecked ? '1px solid #2e7d32' : '1px solid #333'
                          }}
                        >
                          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', minWidth: '155px' }}>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => handleTogglePollDay(poll, dateStr)}
                            />
                            <span style={{ fontWeight: 'bold', color: isChecked ? '#fff' : '#bbb', fontSize: '0.92em' }}>
                              {new Date(dateStr).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
                            </span>
                          </label>

                          {gigClash && (
                            <span style={{ fontSize: '0.75em', color: '#ef5350', fontWeight: 'bold' }}>
                              🎸 Gig: {gigClash.venue}
                            </span>
                          )}
                          {crossBandClash.length > 0 && (
                            <span style={{ fontSize: '0.75em', color: '#ce93d8', fontWeight: 'bold' }}>
                              ⚠️ Other Band: {crossBandClash.map((c) => `${c.member} (${c.otherBandName})`).join(', ')}
                            </span>
                          )}
                          {blackoutClash.length > 0 && (
                            <span style={{ fontSize: '0.75em', color: '#ffb74d', fontWeight: 'bold' }}>
                              🚫 Out: {blackoutClash.map((b) => b.member).join(', ')}
                            </span>
                          )}

                          {isChecked ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span style={{ fontSize: '0.8em', color: '#aaa' }}>From</span>
                              <input
                                type="time"
                                value={mySlot.from}
                                onChange={(e) => handleUpdatePollTime(poll, dateStr, 'from', e.target.value)}
                                style={{ backgroundColor: '#2c2c2c', color: '#fff', border: '1px solid #555', borderRadius: '4px', padding: '4px 6px' }}
                              />
                              <span style={{ fontSize: '0.8em', color: '#aaa' }}>To</span>
                              <input
                                type="time"
                                value={mySlot.to}
                                onChange={(e) => handleUpdatePollTime(poll, dateStr, 'to', e.target.value)}
                                style={{ backgroundColor: '#2c2c2c', color: '#fff', border: '1px solid #555', borderRadius: '4px', padding: '4px 6px' }}
                              />
                            </div>
                          ) : (
                            <span style={{ fontSize: '0.8em', color: '#666' }}>Not selected</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* BAND OVERLAP RESULTS */}
                <div style={{ marginTop: '14px' }}>
                  <strong style={{ fontSize: '0.92em', color: '#fff' }}>Band Overlap Summary:</strong>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
                    {daySummaries
                      .filter((d) => d.availableEntries.length > 0)
                      .map((d) => (
                        <div
                          key={`sum-${d.dateStr}`}
                          style={{
                            padding: '10px 12px',
                            borderRadius: '6px',
                            backgroundColor: d.isFullBandMatch ? 'rgba(27, 94, 32, 0.35)' : '#252525',
                            border: d.isFullBandMatch ? '1px solid #4caf50' : '1px solid #383838',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '10px'
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 'bold', color: d.isFullBandMatch ? '#81c784' : '#fff', fontSize: '0.95em' }}>
                              {d.isFullBandMatch ? '🟢 FULL BAND OVERLAP: ' : '🟡 '}
                              {new Date(d.dateStr).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
                              {d.overlapFrom && d.overlapTo
                                ? ` • ${d.overlapFrom} – ${d.overlapTo} (${(d.overlapMins / 60).toFixed(1)} hrs)`
                                : ' • Times do not overlap'}
                            </div>
                            <div style={{ fontSize: '0.8em', color: '#bbb', marginTop: '3px' }}>
                              {d.availableEntries.map((e) => `${e.member} (${e.slot.from}–${e.slot.to})`).join(' • ')}
                            </div>
                            {d.missingMembers.length > 0 && (
                              <div style={{ fontSize: '0.78em', color: '#ffb74d', marginTop: '2px' }}>
                                Waiting on / unavailable: {d.missingMembers.join(', ')}
                              </div>
                            )}
                          </div>

                          {d.overlapFrom && d.overlapTo && (
                            <button
                              type="button"
                              onClick={() => handleBookFromPoll(poll, d.dateStr, d.overlapFrom, d.overlapTo)}
                              style={{
                                backgroundColor: d.isFullBandMatch ? '#1b5e20' : '#455a64',
                                color: '#fff',
                                border: 'none',
                                padding: '8px 12px',
                                borderRadius: '4px',
                                fontWeight: 'bold',
                                fontSize: '0.82em',
                                cursor: 'pointer'
                              }}
                            >
                              ✓ Book This Slot
                            </button>
                          )}
                        </div>
                      ))}

                    {daySummaries.every((d) => d.availableEntries.length === 0) && (
                      <p style={{ fontSize: '0.85em', color: '#888', margin: 0 }}>
                        No days ticked yet—tick your free days above to start finding an overlap.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          <div style={styles.form}>
            <h3>Book a {currentBand.name} Rehearsal</h3>
            <form onSubmit={handleAddRehearsal}>
              <div style={styles.inputGroup}>
                <input
                  type="date"
                  style={styles.flexInput}
                  value={newRehearsal.date}
                  onChange={(e) => setNewRehearsal({ ...newRehearsal, date: e.target.value })}
                  required
                />
                <input
                  type="time"
                  style={styles.flexInput}
                  value={newRehearsal.startTime}
                  onChange={(e) => setNewRehearsal({ ...newRehearsal, startTime: e.target.value })}
                />
              </div>

              {rehearsalBlackoutConflicts.length > 0 && (
                <div style={{ backgroundColor: '#f57f17', color: '#000', padding: '10px', borderRadius: '4px', marginTop: '5px', fontWeight: 'bold', fontSize: '0.9em' }}>
                  ⚠️ Blackout on this date: {rehearsalBlackoutConflicts.map((b) => `${b.member}${b.reason ? ` (${b.reason})` : ''}`).join(', ')}
                </div>
              )}

              {gigsOnNewRehearsalDate.length > 0 && (
                <div style={{ backgroundColor: '#b71c1c', color: '#fff', padding: '10px', borderRadius: '4px', marginTop: '5px', fontWeight: 'bold', fontSize: '0.9em' }}>
                  🎸 Gig Clash! {currentBand.name} already have a gig on this date ({gigsOnNewRehearsalDate.map((g) => g.venue).join(', ')}).
                </div>
              )}

              {newRehearsalCrossBandClashes.length > 0 && (
                <div style={{ backgroundColor: '#6a1b9a', color: '#fff', padding: '10px', borderRadius: '4px', marginTop: '5px', fontWeight: 'bold', fontSize: '0.9em' }}>
                  ⚠️ Cross-Band Clash: {newRehearsalCrossBandClashes.map((c) => `${c.member} has a gig with ${c.otherBandName} (${c.venue})`).join(' • ')}
                </div>
              )}

              <input
                type="text"
                placeholder="Rehearsal Studio / Location"
                style={styles.input}
                value={newRehearsal.location}
                onChange={(e) => setNewRehearsal({ ...newRehearsal, location: e.target.value })}
                required
              />
              <input
                type="text"
                placeholder="Notes / Songs to practice (Optional)"
                style={styles.input}
                value={newRehearsal.notes}
                onChange={(e) => setNewRehearsal({ ...newRehearsal, notes: e.target.value })}
              />
              <button type="submit" style={styles.button}>Add Rehearsal &amp; Notify Band</button>
            </form>
          </div>

          <h2>Upcoming {currentBand.name} Rehearsals ({upcomingRehearsals.length})</h2>
          {upcomingRehearsals.length === 0 ? (
            <p style={{ color: '#aaa' }}>No upcoming rehearsals booked yet.</p>
          ) : (
            upcomingRehearsals.map((r) => renderRehearsalCard(r, false))
          )}

          {pastRehearsals.length > 0 && (
            <>
              <h2 style={{ marginTop: '30px' }}>Past Rehearsals ({pastRehearsals.length})</h2>
              {pastRehearsals.map((r) => renderRehearsalCard(r, true))}
            </>
          )}
        </>
      )}

      {/* VIEW: CALENDAR */}
      {activeTab === 'calendar' && (
        <>
          <div style={styles.form}>
            <h3>Block Out Dates (Shared Across Bands)</h3>
            <p style={{ fontSize: '0.9em', color: '#aaa', marginTop: 0 }}>
              Holiday blackouts and confirmed gigs in the other bands automatically block shared members on this calendar.
            </p>
            <form onSubmit={handleAddBlackout} style={styles.inputGroup}>
              <div style={{ display: 'flex', flex: 1, gap: '10px', minWidth: '100%' }}>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: '0.8em', color: '#888' }}>Start Date</label>
                  <input type="date" style={styles.input} value={newBlackout.startDate} onChange={(e) => setNewBlackout({ ...newBlackout, startDate: e.target.value })} required />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: '0.8em', color: '#888' }}>End Date (Optional)</label>
                  <input type="date" style={styles.input} value={newBlackout.endDate} onChange={(e) => setNewBlackout({ ...newBlackout, endDate: e.target.value })} />
                </div>
              </div>
              <input type="text" placeholder="Reason (e.g., Holiday, Work)" style={styles.flexInput} value={newBlackout.reason} onChange={(e) => setNewBlackout({ ...newBlackout, reason: e.target.value })} />
              <button type="submit" style={{ ...styles.button, flex: 1, marginTop: '10px', backgroundColor: '#f57f17', color: '#000' }}>Mark Unavailable</button>
            </form>
          </div>

          <div style={{ backgroundColor: 'white', padding: '20px', borderRadius: '8px', color: 'black' }}>
            <Calendar tileContent={({ date, view }) => {
              if (view === 'month') {
                const localDate = new Date(date.getTime() - (date.getTimezoneOffset() * 60000)).toISOString().split('T')[0];

                const dayGigs = activeGigs.filter((g) => g.date === localDate);
                const dayRehearsals = bandRehearsals.filter((r) => r.date === localDate);
                const dayClashes = getCrossBandMemberClashes(localDate, effectiveBandId);
                const dayBlackouts = blackouts.filter((b) => {
                  const sDate = b.startDate || b.date;
                  const eDate = b.endDate || b.date;
                  return localDate >= sDate && localDate <= eDate;
                });

                return (
                  <div>
                    {dayGigs.map((g) => (
                      <div key={g.id} style={{ fontSize: '10px', color: '#1b5e20', marginTop: '2px', fontWeight: 'bold' }}>
                        🎸 {g.venue}
                      </div>
                    ))}
                    {dayRehearsals.map((r) => (
                      <div key={r.id} style={{ fontSize: '10px', color: '#0277bd', marginTop: '2px', fontWeight: 'bold' }}>
                        🎤 {r.location}
                      </div>
                    ))}
                    {dayClashes.map((c, idx) => (
                      <div key={`${c.member}-${idx}`} style={{ fontSize: '10px', color: '#6a1b9a', marginTop: '2px', fontWeight: 'bold' }}>
                        🚫 {c.member} ({c.otherBandName})
                      </div>
                    ))}
                    {dayBlackouts.map((b) => (
                      <div
                        key={b.id}
                        onClick={() => currentUser === b.member ? deleteBlackout(b.id) : null}
                        style={{
                          fontSize: '10px',
                          color: '#d32f2f',
                          marginTop: '2px',
                          fontWeight: 'bold',
                          cursor: currentUser === b.member ? 'pointer' : 'default'
                        }}
                      >
                        🚫 {b.member}
                      </div>
                    ))}
                  </div>
                );
              }
              return null;
            }} />
          </div>
        </>
      )}

      {/* CLEAN STAGE PRINT SHEET (HIDDEN ON SCREEN, SHOWN ON PRINT) */}
      <div className="print-only-setlist">
        <h1>{currentBand.name} — {setlistTitle || 'Setlist'}</h1>
        <div className="print-meta">
          {setlistItems.length} Songs • Total Runtime: {formatSeconds(totalSetSeconds)} (Target: {targetMinutes} mins)
        </div>
        <ol>
          {setlistItems.map((song, idx) => (
            <li key={`print-${song.id}-${idx}`}>
              {song.title} {song.capo > 0 ? `[Capo ${song.capo}]` : ''} <span>({formatSeconds(song.durationSec)})</span>
            </li>
          ))}
        </ol>
      </div>

      {/* VIEW: SETLISTS & REPERTOIRE SUB-TOGGLE */}
      {activeTab === 'songs' && (
        <>
          <div style={{ display: 'flex', gap: '8px', marginBottom: '20px' }}>
            <button
              type="button"
              onClick={() => setSongsSubView('setlists')}
              style={{
                flex: 1,
                padding: '12px',
                borderRadius: '6px',
                border: songsSubView === 'setlists' ? `2px solid ${accent}` : '1px solid #444',
                backgroundColor: songsSubView === 'setlists' ? accent : '#1e1e1e',
                color: '#fff',
                fontWeight: 'bold',
                fontSize: '0.95em',
                cursor: 'pointer'
              }}
            >
              📋 Setlists ({bandSetlists.length})
            </button>
            <button
              type="button"
              onClick={() => setSongsSubView('repertoire')}
              style={{
                flex: 1,
                padding: '12px',
                borderRadius: '6px',
                border: songsSubView === 'repertoire' ? `2px solid ${accent}` : '1px solid #444',
                backgroundColor: songsSubView === 'repertoire' ? accent : '#1e1e1e',
                color: '#fff',
                fontWeight: 'bold',
                fontSize: '0.95em',
                cursor: 'pointer'
              }}
            >
              🎸 Repertoire &amp; Ideas ({activeSongs.length} / {ideaSongs.length})
            </button>
          </div>

          {/* SUB-VIEW 1: SETLISTS */}
          {songsSubView === 'setlists' && (
            <>
              <div style={styles.form}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <h3 style={{ margin: 0 }}>
                    {currentBand.name} Setlist Builder {editingSetlistId ? `(Editing: ${setlistTitle})` : ''}
                  </h3>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={handleNewBlankSetlist}
                      style={styles.actionButton}
                    >
                      + New Blank Set
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveSetlist}
                      style={{ ...styles.actionButton, backgroundColor: '#1b5e20', borderColor: '#1b5e20', color: '#fff', fontWeight: 'bold' }}
                    >
                      💾 {editingSetlistId ? 'Update Saved Setlist' : 'Save Setlist'}
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      style={{ ...styles.actionButton, backgroundColor: '#263238', color: '#fff' }}
                    >
                      🖨️ Print Setlist
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        window.history.pushState({ view: 'stageSetlist' }, '');
                        setIsSetlistFullscreen(true);
                      }}
                      disabled={setlistItems.length === 0}
                      style={{
                        ...styles.actionButton,
                        backgroundColor: setlistItems.length === 0 ? '#2c2c2c' : accent,
                        borderColor: setlistItems.length === 0 ? '#444' : accent,
                        color: '#fff',
                        fontWeight: 'bold',
                        opacity: setlistItems.length === 0 ? 0.5 : 1
                      }}
                    >
                      📺 Full Screen
                    </button>
                  </div>
                </div>

                <div style={styles.inputGroup}>
                  <input
                    type="text"
                    placeholder="Setlist Name (e.g. Set 1, Pub Gig, 45-Min Slot)"
                    style={styles.flexInput}
                    value={setlistTitle}
                    onChange={(e) => setSetlistTitle(e.target.value)}
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '10px 0' }}>
                    <label style={{ fontSize: '0.85em', color: '#aaa' }}>Slot Target (mins):</label>
                    <input
                      type="number"
                      min="1"
                      max="240"
                      value={targetMinutes}
                      onChange={(e) => setTargetMinutes(e.target.value)}
                      style={{ ...styles.input, width: '85px', margin: 0 }}
                    />
                  </div>
                </div>

                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: '4px',
                    marginBottom: '12px',
                    fontWeight: 'bold',
                    backgroundColor: isOverTarget ? '#b71c1c' : '#1b5e20',
                    color: '#fff'
                  }}
                >
                  {setlistTitle || 'Setlist'}: {formatSeconds(totalSetSeconds)} / {formatSeconds(targetSeconds)} ({setlistItems.length} songs)
                  {isOverTarget ? ' — OVER TARGET TIME!' : ''}
                </div>

                {setlistItems.length === 0 ? (
                  <p style={{ color: '#aaa', fontSize: '0.9em' }}>
                    Load a saved setlist below or tap any song in <strong>Quick-Add from Repertoire</strong> to build a run order.
                  </p>
                ) : (
                  <div>
                    {setlistItems.map((song, idx) => (
                      <div
                        key={`${song.id}-${idx}`}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '10px',
                          backgroundColor: '#2c2c2c',
                          borderRadius: '4px',
                          marginBottom: '8px',
                          gap: '10px'
                        }}
                      >
                        <div>
                          <strong>{idx + 1}. {song.title}</strong>
                          <span style={{ color: '#aaa', fontSize: '0.85em', marginLeft: '8px' }}>
                            ({formatSeconds(song.durationSec)})
                            {song.capo > 0 ? ` • Capo ${song.capo}` : ''}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button type="button" style={styles.actionButton} onClick={() => handleOpenLyricsModal(song)}>🎸</button>
                          <button
                            type="button"
                            disabled={idx === 0}
                            style={{ ...styles.actionButton, opacity: idx === 0 ? 0.35 : 1 }}
                            onClick={() => moveSetlistItem(idx, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={idx === setlistItems.length - 1}
                            style={{ ...styles.actionButton, opacity: idx === setlistItems.length - 1 ? 0.35 : 1 }}
                            onClick={() => moveSetlistItem(idx, 1)}
                          >
                            ↓
                          </button>
                          <button type="button" style={{ ...styles.actionButton, color: '#ef5350' }} onClick={() => removeSetlistItem(idx)}>✕</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* SAVED SETLISTS LIST */}
                {bandSetlists.length > 0 && (
                  <div style={{ marginTop: '20px', paddingTop: '15px', borderTop: '1px solid #333' }}>
                    <h4 style={{ margin: '0 0 10px 0' }}>Saved {currentBand.name} Setlists ({bandSetlists.length})</h4>
                    {bandSetlists.map((sl) => (
                      <div
                        key={sl.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '10px',
                          backgroundColor: '#252525',
                          borderRadius: '4px',
                          marginBottom: '8px',
                          flexWrap: 'wrap',
                          gap: '8px'
                        }}
                      >
                        <div>
                          <strong>{sl.title}</strong>
                          <span style={{ color: '#aaa', fontSize: '0.85em', marginLeft: '10px' }}>
                            {formatSeconds(sl.totalSeconds)} / {sl.targetMinutes}m • {(sl.songIds || []).length} songs
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            style={{ ...styles.actionButton, backgroundColor: accent, borderColor: accent, color: '#fff', fontWeight: 'bold' }}
                            onClick={() => {
                              handleLoadSetlist(sl);
                              window.history.pushState({ view: 'stageSetlist' }, '');
                              setIsSetlistFullscreen(true);
                            }}
                          >
                            📺 Full Screen
                          </button>
                          <button type="button" style={styles.actionButton} onClick={() => handleLoadSetlist(sl)}>
                            Load / Edit
                          </button>
                          <button type="button" style={{ ...styles.actionButton, color: '#ef5350' }} onClick={() => handleDeleteSavedSetlist(sl.id, sl.title)}>
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* COMPACT QUICK-ADD PICKER FROM ACTIVE REPERTOIRE */}
              <div style={styles.form}>
                <h3 style={{ marginTop: 0 }}>Quick-Add from {currentBand.name} Repertoire ({activeSongs.length})</h3>
                {activeSongs.length === 0 ? (
                  <p style={{ color: '#aaa', margin: 0 }}>
                    No active songs yet—switch to <strong>🎸 Repertoire &amp; Ideas</strong> above to add songs.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {activeSongs.map((song) => {
                      const inCurrentSetCount = selectedSetlistSongIds.filter((id) => id === song.id).length;
                      return (
                        <button
                          key={`quick-${song.id}`}
                          type="button"
                          onClick={() => addSongToSetlist(song.id)}
                          style={{
                            padding: '7px 11px',
                            borderRadius: '5px',
                            border: inCurrentSetCount > 0 ? '1px solid #4caf50' : '1px solid #444',
                            backgroundColor: inCurrentSetCount > 0 ? 'rgba(27, 94, 32, 0.35)' : '#262626',
                            color: '#fff',
                            fontSize: '0.85em',
                            cursor: 'pointer',
                            textAlign: 'left'
                          }}
                        >
                          + {song.title}{' '}
                          <span style={{ color: '#aaa', fontSize: '0.85em' }}>
                            ({formatSeconds(song.durationSec)})
                          </span>
                          {inCurrentSetCount > 0 && (
                            <span style={{ marginLeft: '6px', color: '#81c784', fontWeight: 'bold' }}>
                              ✓{inCurrentSetCount > 1 ? `×${inCurrentSetCount}` : ''}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* SUB-VIEW 2: REPERTOIRE & IDEAS */}
          {songsSubView === 'repertoire' && (
            <>
              {effectiveBandId === 'cult-fiction' && (
                <button
                  type="button"
                  onClick={handleSeedCultSongs}
                  style={{ ...styles.button, backgroundColor: '#00838f', marginBottom: '15px' }}
                >
                  ⚡ Load Top 20 Cult Classics into Active Repertoire
                </button>
              )}

              <div style={styles.form}>
                <h3>Add to {currentBand.name} Song Database</h3>

                <form onSubmit={handleAddSong} style={styles.inputGroup}>
                  <input type="text" placeholder="Song Title" style={styles.flexInput} value={newSong.title} onChange={(e) => setNewSong({ ...newSong, title: e.target.value })} required />
                  <input type="text" placeholder="Original Artist" style={styles.flexInput} value={newSong.artist} onChange={(e) => setNewSong({ ...newSong, artist: e.target.value })} />
                  <input type="text" placeholder="Length (mm:ss, e.g. 3:45)" style={{ ...styles.flexInput, maxWidth: '170px' }} value={newSong.durationInput} onChange={(e) => setNewSong({ ...newSong, durationInput: e.target.value })} />
                  <select
                    style={{ ...styles.flexInput, maxWidth: '130px' }}
                    value={newSong.capo}
                    onChange={(e) => setNewSong({ ...newSong, capo: Number(e.target.value) })}
                  >
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((fret) => (
                      <option key={fret} value={fret}>
                        {fret === 0 ? 'No Capo' : `Capo ${fret}`}
                      </option>
                    ))}
                  </select>
                  <select style={styles.input} value={newSong.status} onChange={(e) => setNewSong({ ...newSong, status: e.target.value })}>
                    <option value="Idea">Song Idea (Pitch to the band)</option>
                    <option value="Active">Active Repertoire (We can play this)</option>
                  </select>
                  <button type="submit" style={{ ...styles.button, flex: 1, marginTop: '10px' }}>Add Song</button>
                </form>
              </div>

              <h2>Song Ideas ({ideaSongs.length})</h2>
              {ideaSongs.length === 0 && <p style={{ color: '#aaa' }}>No song ideas pitched yet.</p>}
              {ideaSongs.map((song) => {
                const votes = song.votes || [];
                const noVotes = song.noVotes || [];
                const hasVotedYes = votes.includes(currentUser);
                const hasVotedNo = noVotes.includes(currentUser);

                return (
                  <div key={song.id} style={styles.card('#2196f3')}>
                    <button style={{ ...styles.actionButton, position: 'absolute', right: '20px', top: '20px' }} onClick={() => deleteSong(song.id)}>Delete</button>
                    <h3 style={{ margin: '0 0 5px 0' }}>
                      {song.title} <span style={{ fontSize: '0.7em', color: '#888' }}>by {song.artist}</span>
                      {song.durationSec > 0 && <span style={{ fontSize: '0.7em', color: '#aaa', marginLeft: '10px' }}>⏱️ {formatSeconds(song.durationSec)}</span>}
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.9em', color: '#aaa' }}>Suggested by: {song.suggestedBy}</p>

                    <div style={{ marginTop: '12px', display: 'flex', gap: '10px' }}>
                      <button
                        onClick={() => toggleSongVote(song, 'yes')}
                        style={{
                          backgroundColor: hasVotedYes ? '#1b5e20' : 'transparent',
                          color: hasVotedYes ? '#fff' : '#4caf50',
                          border: '1px solid #4caf50',
                          padding: '5px 15px',
                          borderRadius: '20px',
                          cursor: 'pointer',
                          fontWeight: 'bold',
                          fontSize: '0.9em'
                        }}
                      >
                        👍 Yes ({votes.length})
                      </button>
                      <button
                        onClick={() => toggleSongVote(song, 'no')}
                        style={{
                          backgroundColor: hasVotedNo ? '#b71c1c' : 'transparent',
                          color: hasVotedNo ? '#fff' : '#ef5350',
                          border: '1px solid #ef5350',
                          padding: '5px 15px',
                          borderRadius: '20px',
                          cursor: 'pointer',
                          fontWeight: 'bold',
                          fontSize: '0.9em'
                        }}
                      >
                        👎 No ({noVotes.length})
                      </button>
                    </div>

                    {votes.length >= 1 && (
                      <div style={{ marginTop: '12px', display: 'flex', gap: '10px' }}>
                        <button
                          onClick={() => handleAddToSet(song)}
                          style={{ flex: 1, backgroundColor: '#1b5e20', color: 'white', padding: '8px', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                        >
                          Move to Active Repertoire
                        </button>
                        <button
                          onClick={() => handleRejectSong(song.id, song.title)}
                          style={{ flex: 1, backgroundColor: '#d32f2f', color: 'white', padding: '8px', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                        >
                          Scrap Song
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              {(bandSongs.some((s) => !s.durationSec || s.durationSec <= 0) ||
                activeSongs.some((s) => !s.lyrics || !s.lyrics.trim())) && (
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '20px' }}>
                  {bandSongs.some((s) => !s.durationSec || s.durationSec <= 0) && (
                    <button
                      type="button"
                      onClick={handleAutoFillSongLengths}
                      disabled={isFetchingDurations}
                      style={{ ...styles.button, flex: 1, minWidth: '220px', backgroundColor: '#00838f', marginTop: 0 }}
                    >
                      {isFetchingDurations
                        ? '⏳ Looking up song lengths...'
                        : '⚡ Auto-Fill Missing Song Lengths'}
                    </button>
                  )}

                  {activeSongs.some((s) => !s.lyrics || !s.lyrics.trim()) && (
                    <button
                      type="button"
                      onClick={handleAutoFillRepertoireLyrics}
                      disabled={isFetchingLyrics}
                      style={{ ...styles.button, flex: 1, minWidth: '220px', backgroundColor: '#4527a0', marginTop: 0 }}
                    >
                      {isFetchingLyrics
                        ? '⏳ Importing lyrics...'
                        : '📜 Auto-Fill Missing Lyrics'}
                    </button>
                  )}
                </div>
              )}

              <h2>Current Repertoire ({activeSongs.length})</h2>
              {activeSongs.length === 0 && <p style={{ color: '#aaa' }}>No active songs added yet.</p>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '12px', marginBottom: '30px' }}>
                {activeSongs.map((song) => {
                  const hasChords = /\[[^\]]+\]/.test(song.lyrics || '');
                  return (
                    <div key={song.id} style={{ ...styles.card('#4caf50'), marginBottom: 0, padding: '15px' }}>
                      <button style={{ ...styles.actionButton, position: 'absolute', right: '10px', top: '10px', padding: '2px 6px' }} onClick={() => deleteSong(song.id)}>✕</button>
                      <h4 style={{ margin: '0 24px 4px 0', fontSize: '1.05em' }}>{song.title}</h4>
                      <p style={{ margin: '0 0 8px 0', fontSize: '0.8em', color: '#aaa' }}>
                        {song.artist} {song.durationSec > 0 ? `• ${formatSeconds(song.durationSec)}` : ''}
                        {song.capo > 0 ? ` • Capo ${song.capo}` : ''}
                        {song.transposeSteps ? ` • Key ${song.transposeSteps > 0 ? `+${song.transposeSteps}` : song.transposeSteps}` : ''}
                      </p>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <button
                          onClick={() => {
                            addSongToSetlist(song.id);
                            setSongsSubView('setlists');
                          }}
                          style={{ ...styles.actionButton, flex: 1, backgroundColor: '#263238', color: '#fff' }}
                        >
                          + Setlist
                        </button>
                        <button
                          onClick={() => handleOpenLyricsModal(song)}
                          style={{
                            ...styles.actionButton,
                            backgroundColor: song.lyrics ? '#311b92' : 'transparent',
                            borderColor: song.lyrics ? '#673ab7' : '#444',
                            color: song.lyrics ? '#d1c4e9' : '#aaa'
                          }}
                          title="Open Full-Screen Chords & Lyrics"
                        >
                          {hasChords ? '🎸 Chords' : song.lyrics ? '📜 Lyrics' : '+ Chords/Lyrics'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      {/* VIEW: BAND DOCS & SAVED SETLISTS */}
      {activeTab === 'docs' && (
        <>
          <div style={styles.form}>
            <h3>Upload PAT / PLI / Setlist Document ({currentBand.name})</h3>
            <form onSubmit={handleFileUpload}>
              <select style={styles.input} value={docType} onChange={(e) => setDocType(e.target.value)}>
                <option>PLI Certificate</option>
                <option>PAT Testing Results</option>
                <option>Setlist</option>
                <option>Stage Plot / Tech Spec</option>
                <option>Other</option>
              </select>
              <input type="file" style={styles.input} onChange={(e) => setUploadFile(e.target.files[0])} />
              <button type="submit" style={styles.button} disabled={isUploading}>
                {isUploading ? 'Uploading...' : 'Upload File to Band Drive'}
              </button>
            </form>
          </div>

          <h2>Saved Setlists ({bandSetlists.length})</h2>
          {bandSetlists.length === 0 ? (
            <p style={{ color: '#aaa', marginBottom: '25px' }}>No saved setlists yet—build and save one in the Setlist tab.</p>
          ) : (
            bandSetlists.map((sl) => (
              <div key={sl.id} style={styles.card('#4caf50')}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <h3 style={{ margin: '0 0 5px 0' }}>🎵 {sl.title}</h3>
                    <p style={{ margin: 0, fontSize: '0.9em', color: '#aaa' }}>
                      Runtime: {formatSeconds(sl.totalSeconds)} (Target: {sl.targetMinutes} mins) • {(sl.songIds || []).length} songs
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      style={{ ...styles.actionButton, backgroundColor: accent, borderColor: accent, color: '#fff', fontWeight: 'bold' }}
                      onClick={() => {
                        handleLoadSetlist(sl);
                        window.history.pushState({ view: 'stageSetlist' }, '');
                        setIsSetlistFullscreen(true);
                      }}
                    >
                      📺 Full Screen
                    </button>
                    <button style={styles.actionButton} onClick={() => handleLoadSetlist(sl)}>
                      Open / Print Setlist
                    </button>
                    <button style={{ ...styles.actionButton, color: '#ef5350' }} onClick={() => handleDeleteSavedSetlist(sl.id, sl.title)}>
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}

          <h2>Uploaded Documents ({bandDocs.length})</h2>
          {bandDocs.length === 0 && <p style={{ color: '#aaa' }}>No uploaded files yet.</p>}
          {bandDocs.map((docItem) => (
            <div key={docItem.id} style={styles.card('#9c27b0')}>
              <button style={{ ...styles.actionButton, position: 'absolute', right: '20px', top: '20px' }} onClick={() => deleteDocItem(docItem.id)}>Delete</button>
              <h3 style={{ margin: '0 0 5px 0' }}>{docItem.type}</h3>
              <p style={{ margin: '0 0 10px 0', fontSize: '0.9em', color: '#aaa' }}>Uploaded by {docItem.uploadedBy}</p>
              <a href={docItem.url} target="_blank" rel="noreferrer" style={{ color: '#64b5f6', textDecoration: 'none', fontWeight: 'bold' }}>
                🔗 Open Document ({docItem.name})
              </a>
            </div>
          ))}
        </>
      )}

      {/* VIEW: ROSTER & BAND ASSIGNMENTS */}
      {activeTab === 'roster' && (
        <>
          <div style={styles.form}>
            <h3>Add Band Member</h3>
            <p style={{ fontSize: '0.85em', color: '#aaa', marginTop: 0 }}>
              Add their name, email, and band(s) here. They can then open the app and click "First time here? Set your password" to create their login.
            </p>
            <form onSubmit={handleAddRosterMember} style={styles.inputGroup}>
              <input
                type="text"
                placeholder="Member Name"
                style={styles.flexInput}
                value={newMemberForm.name}
                onChange={(e) => setNewMemberForm({ ...newMemberForm, name: e.target.value })}
                required
              />
              <input
                type="email"
                placeholder="Member Email (Required for password setup)"
                style={styles.flexInput}
                value={newMemberForm.email}
                onChange={(e) => setNewMemberForm({ ...newMemberForm, email: e.target.value })}
                required
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', flexWrap: 'wrap' }}>
                {BANDS.map((b) => (
                  <label key={b.id} style={{ fontSize: '0.9em', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={newMemberForm.bands.includes(b.id)}
                      onChange={() =>
                        setNewMemberForm((prev) => ({
                          ...prev,
                          bands: prev.bands.includes(b.id)
                            ? prev.bands.filter((id) => id !== b.id)
                            : [...prev.bands, b.id]
                        }))
                      }
                    />{' '}
                    {b.name}
                  </label>
                ))}
              </div>
              <button type="submit" style={styles.button}>Add Member to Roster</button>
            </form>
          </div>

          <h2>Roster &amp; Cross-Band Assignments</h2>
          {profiles
            .filter((p) => p.name || p.email)
            .map((p) => (
              <div key={p.id} style={styles.card(accent)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <strong style={{ fontSize: '1.1em' }}>{p.name || p.email}</strong>
                    {p.email && <div style={{ fontSize: '0.85em', color: '#aaa' }}>{p.email}</div>}
                  </div>
                  <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                    {BANDS.map((b) => (
                      <label key={b.id} style={{ fontSize: '0.85em', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={(p.bands || []).includes(b.id)}
                          onChange={() => toggleMemberBand(p, b.id)}
                        />{' '}
                        {b.name}
                      </label>
                    ))}
                    {p.id !== authUser.uid && p.uid !== authUser.uid && (
                      <button style={styles.actionButton} onClick={() => deleteRosterMember(p.id, p.name || p.email)}>
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
        </>
      )}
    </div>
  );
};

export default App;