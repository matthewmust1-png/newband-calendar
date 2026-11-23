import React, { useState, useEffect } from 'react';
import './App.css';
import Calendar from 'react-calendar';
import 'react-calendar/dist/Calendar.css';
import { collection, addDoc, onSnapshot, query, orderBy, doc, updateDoc, deleteDoc } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from './firebaseConfig';
import { requestNotificationPermission } from './firebaseMessaging';

// Import your CrossFire logo
import logo from './logo.png';

const App = () => {
  // --- STATES ---
  const [activeTab, setActiveTab] = useState('gigs'); // 'gigs', 'past', 'calendar', 'songs', 'docs'
  const [currentUser, setCurrentUser] = useState(localStorage.getItem('crossfireUser') || ''); 
  const bandMembers = ['Matt Must', 'Tony Woods', 'Tom Clark', 'Tom Cooke'];

  // Gigs Data
  const [gigs, setGigs] = useState([]);
  const [newGig, setNewGig] = useState({ date: '', startTime: '', venue: '', customVenue: '', details: '', pay: '' });
  const [editingGigId, setEditingGigId] = useState(null);
  const [editFormData, setEditFormData] = useState({ date: '', startTime: '', venue: '', customVenue: '', details: '', pay: '' });

  // Blackout Dates
  const [blackouts, setBlackouts] = useState([]);
  const [newBlackout, setNewBlackout] = useState({ startDate: '', endDate: '', reason: '' });

  // Songs Data
  const [songs, setSongs] = useState([]);
  const [newSong, setNewSong] = useState({ title: '', artist: '', status: 'Idea' });

  // Docs Data
  const [documents, setDocuments] = useState([]);
  const [uploadFile, setUploadFile] = useState(null);
  const [docType, setDocType] = useState('PLI Certificate');
  const [isUploading, setIsUploading] = useState(false);

  const popularVenues = [
    "Bear and Sheep - Lincoln", "Black Bull - Kirton", "Boston Bowl - Boston",
    "Lion and Snake - Lincoln", "Old Nicks - Horncastle", "Scala - Boston",
    "The Ball House - Boston", "The Carps - Boston", "The Castle Inn - Frieston",
    "The Kings Head - Louth", "The Mallard - Boston", "The Stack - Lincoln",
    "The Thatched Cottage - Sutterton", "The Three Monkeys - Skegness", "Other/Custom Venue..."
  ];

  // --- EFFECTS (Data Fetching) ---
  useEffect(() => {
    if (currentUser) requestNotificationPermission(currentUser);
  }, [currentUser]);

  useEffect(() => {
    const qGigs = query(collection(db, 'gigs'), orderBy('date'));
    const unsubGigs = onSnapshot(qGigs, (snapshot) => {
      setGigs(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });

    const qBlackouts = query(collection(db, 'blackouts')); 
    const unsubBlackouts = onSnapshot(qBlackouts, (snapshot) => {
      setBlackouts(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });

    const qSongs = query(collection(db, 'songs'));
    const unsubSongs = onSnapshot(qSongs, (snapshot) => {
      setSongs(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });

    const qDocs = query(collection(db, 'documents'), orderBy('uploadDate', 'desc'));
    const unsubDocs = onSnapshot(qDocs, (snapshot) => {
      setDocuments(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });

    return () => { unsubGigs(); unsubBlackouts(); unsubSongs(); unsubDocs(); };
  }, []);

  // --- DATE FILTERING LOGIC ---
  const todayStr = new Date(new Date().getTime() - (new Date().getTimezoneOffset() * 60000)).toISOString().split('T')[0];
  const upcomingGigs = gigs
    .filter(g => g.date >= todayStr)
    .sort((a, b) => {
      const aConfirmed = bandMembers.every(m => a.availability?.[m] === 'Available');
      const bConfirmed = bandMembers.every(m => b.availability?.[m] === 'Available');

      // Put unconfirmed gigs at the top
      if (!aConfirmed && bConfirmed) return -1;
      if (aConfirmed && !bConfirmed) return 1;

      // Otherwise, keep them in chronological order
      return a.date.localeCompare(b.date);
    });
  const pastGigs = gigs.filter(g => g.date < todayStr).reverse(); 

  // --- HANDLERS ---
  const handleLogin = (name) => { setCurrentUser(name); localStorage.setItem('crossfireUser', name); };
  const handleLogout = () => { setCurrentUser(''); localStorage.removeItem('crossfireUser'); };

  // GIG HANDLERS
  const handleAddGig = async (e) => {
    e.preventDefault();
    const finalVenue = newGig.venue === "Other/Custom Venue..." ? newGig.customVenue : newGig.venue;
    if (!newGig.date || !finalVenue) return alert("Date and venue required.");
    
    const availability = {};
    bandMembers.forEach(m => availability[m] = 'Pending');
    availability[currentUser] = 'Available';

    try {
      await addDoc(collection(db, 'gigs'), { ...newGig, venue: finalVenue, addedByUserId: currentUser, availability });
      setNewGig({ date: '', startTime: '', venue: '', customVenue: '', details: '', pay: '' }); 
      setActiveTab('gigs');
    } catch (error) { alert("Save failed: " + error.message); }
  };

  const updateAvailability = async (gigId, currentStatus) => {
    const nextStatus = currentStatus === 'Available' ? 'Unavailable' : currentStatus === 'Unavailable' ? 'Pending' : 'Available';
    await updateDoc(doc(db, 'gigs', gigId), { [`availability.${currentUser}`]: nextStatus });
  };

  const deleteGig = async (id) => { if (window.confirm("Delete this gig?")) await deleteDoc(doc(db, 'gigs', id)); };
  
  const handleEditClick = (gig) => {
    setEditingGigId(gig.id);
    const isPop = popularVenues.includes(gig.venue);
    setEditFormData({ ...gig, venue: isPop ? gig.venue : 'Other/Custom Venue...', customVenue: isPop ? '' : gig.venue });
  };
  
  const handleSaveEdit = async (id) => {
    const finalVenue = editFormData.venue === "Other/Custom Venue..." ? editFormData.customVenue : editFormData.venue;
    await updateDoc(doc(db, 'gigs', id), { ...editFormData, venue: finalVenue });
    setEditingGigId(null);
  };

  // BLACKOUT HANDLERS
  const handleAddBlackout = async (e) => {
    e.preventDefault();
    if (!newBlackout.startDate) return alert("Start date required");
    
    const end = newBlackout.endDate || newBlackout.startDate;
    if (end < newBlackout.startDate) return alert("End date cannot be before start date");

    await addDoc(collection(db, 'blackouts'), { startDate: newBlackout.startDate, endDate: end, reason: newBlackout.reason, member: currentUser });
    setNewBlackout({ startDate: '', endDate: '', reason: '' });
  };
  const deleteBlackout = async (id) => { if (window.confirm("Remove this blackout block?")) await deleteDoc(doc(db, 'blackouts', id)); };

  // SONG HANDLERS
  const handleAddSong = async (e) => {
    e.preventDefault();
    if (!newSong.title) return alert("Song title required");
    await addDoc(collection(db, 'songs'), { 
      ...newSong, 
      suggestedBy: currentUser, 
      dateAdded: new Date().toISOString(),
      votes: [currentUser] // Automatically adds a vote from the person suggesting it
    });
    setNewSong({ title: '', artist: '', status: 'Idea' });
  };
  
  const deleteSong = async (id) => { if (window.confirm("Delete this song?")) await deleteDoc(doc(db, 'songs', id)); };

  const toggleSongVote = async (song, voteType) => {
    const yesVotes = song.votes || [];
    const noVotes = song.noVotes || [];

    let newYesVotes = yesVotes;
    let newNoVotes = noVotes;

    if (voteType === 'yes') {
      const hasVotedYes = yesVotes.includes(currentUser);
      newYesVotes = hasVotedYes
        ? yesVotes.filter(user => user !== currentUser)
        : [...yesVotes, currentUser];
      newNoVotes = noVotes.filter(user => user !== currentUser);
    } else {
      const hasVotedNo = noVotes.includes(currentUser);
      newNoVotes = hasVotedNo
        ? noVotes.filter(user => user !== currentUser)
        : [...noVotes, currentUser];
      newYesVotes = yesVotes.filter(user => user !== currentUser);
    }

    await updateDoc(doc(db, 'songs', song.id), {
      votes: newYesVotes,
      noVotes: newNoVotes
    });
  };

  // NEW: Move Song to Repertoire
  const handleAddToSet = async (song) => {
    try {
      await updateDoc(doc(db, 'songs', song.id), { 
        status: 'Active',
        dateLearned: new Date().toISOString()
      });
    } catch (error) {
      console.error("Failed to update song status:", error);
      alert("Error moving song. Check your connection.");
    }
  };

  // NEW: Delete Failed Song Idea
  const handleRejectSong = async (songId, songTitle) => {
    const confirmDelete = window.confirm(`Are you sure you want to scrap "${songTitle}"?`);
    if (confirmDelete) {
      try {
        await deleteDoc(doc(db, 'songs', songId));
      } catch (error) {
        console.error("Failed to delete song idea:", error);
      }
    }
  };

  // DOC HANDLERS
  const handleFileUpload = async (e) => {
    e.preventDefault();
    if (!uploadFile) return alert("Please select a file first.");
    setIsUploading(true);
    try {
      const fileRef = ref(storage, `bandDocs/${Date.now()}_${uploadFile.name}`);
      await uploadBytes(fileRef, uploadFile);
      const url = await getDownloadURL(fileRef);
      await addDoc(collection(db, 'documents'), { name: uploadFile.name, url: url, type: docType, uploadedBy: currentUser, uploadDate: new Date().toISOString() });
      setUploadFile(null);
      alert("Document uploaded safely!");
    } catch (error) { alert("Upload failed: " + error.message); }
    setIsUploading(false);
  };
  const deleteDocItem = async (id) => { if (window.confirm("Remove this document?")) await deleteDoc(doc(db, 'documents', id)); };

  // --- STYLES ---
  const styles = {
    container: { backgroundColor: '#121212', color: '#e0e0e0', minHeight: '100vh', padding: '20px', fontFamily: 'Arial, sans-serif' },
    header: { borderBottom: '2px solid #b71c1c', paddingBottom: '10px', textTransform: 'uppercase', letterSpacing: '2px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
    navBar: { display: 'flex', gap: '10px', margin: '20px 0', overflowX: 'auto', paddingBottom: '5px' },
    navBtn: (isActive) => ({ flex: 1, minWidth: '100px', padding: '12px', fontSize: '15px', cursor: 'pointer', backgroundColor: isActive ? '#b71c1c' : '#2c2c2c', color: '#fff', border: 'none', borderRadius: '5px', fontWeight: 'bold' }),
    form: { backgroundColor: '#1e1e1e', padding: '20px', borderRadius: '8px', marginBottom: '30px', border: '1px solid #333' },
    input: { display: 'block', width: '100%', padding: '10px', margin: '10px 0', backgroundColor: '#2c2c2c', color: '#fff', border: '1px solid #444', borderRadius: '4px', boxSizing: 'border-box' },
    inputGroup: { display: 'flex', gap: '10px', flexWrap: 'wrap' },
    flexInput: { flex: 1, minWidth: '130px', padding: '10px', margin: '10px 0', backgroundColor: '#2c2c2c', color: '#fff', border: '1px solid #444', borderRadius: '4px', boxSizing: 'border-box' },
    button: { backgroundColor: '#b71c1c', color: '#fff', padding: '10px 20px', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', textTransform: 'uppercase', marginTop: '10px', width: '100%' },
    card: (borderColor) => ({ backgroundColor: '#1e1e1e', padding: '20px', borderRadius: '8px', marginBottom: '15px', borderLeft: `4px solid ${borderColor}`, position: 'relative' }),
    actionButton: { position: 'absolute', top: '20px', backgroundColor: 'transparent', color: '#888', border: '1px solid #444', padding: '5px 10px', borderRadius: '4px', cursor: 'pointer', fontSize: '0.8em' },
    badge: (status) => ({ padding: '5px 10px', borderRadius: '4px', fontSize: '0.9em', cursor: 'pointer', backgroundColor: status === 'Available' ? '#1b5e20' : status === 'Unavailable' ? '#b71c1c' : '#424242' }),
    banner: (bgColor, textColor) => ({ backgroundColor: bgColor, color: textColor, padding: '5px 10px', borderRadius: '4px', display: 'inline-block', fontWeight: 'bold', marginBottom: '15px', fontSize: '0.85em' })
  };

  // --- REUSABLE GIG CARD COMPONENT ---
  const renderGigCard = (gig) => {
    if (editingGigId === gig.id) {
      return (
        <div key={gig.id} style={styles.card('#b71c1c')}>
          <h3 style={{marginTop: 0}}>Edit Gig</h3>
          <div style={styles.inputGroup}>
            <input type="date" style={styles.flexInput} value={editFormData.date} onChange={e => setEditFormData({...editFormData, date: e.target.value})} />
            <input type="time" style={styles.flexInput} value={editFormData.startTime} onChange={e => setEditFormData({...editFormData, startTime: e.target.value})} />
          </div>
          <select style={styles.input} value={editFormData.venue} onChange={e => setEditFormData({...editFormData, venue: e.target.value})}>
            {popularVenues.map(v => <option key={v} value={v}>{v}</option>)}
          </select>
          {editFormData.venue === "Other/Custom Venue..." && <input type="text" style={styles.input} value={editFormData.customVenue} onChange={e => setEditFormData({...editFormData, customVenue: e.target.value})} />}
          <input type="text" style={styles.input} value={editFormData.pay} onChange={e => setEditFormData({...editFormData, pay: e.target.value})} />
          <input type="text" style={styles.input} value={editFormData.details} onChange={e => setEditFormData({...editFormData, details: e.target.value})} />
          <div style={{ display: 'flex', gap: '10px', marginTop: '15px' }}>
            <button onClick={() => handleSaveEdit(gig.id)} style={{...styles.button, margin: 0, flex: 1, backgroundColor: '#1b5e20'}}>Save</button>
            <button onClick={() => setEditingGigId(null)} style={{...styles.button, margin: 0, flex: 1, backgroundColor: '#424242'}}>Cancel</button>
          </div>
        </div>
      );
    }

    const allAvailable = bandMembers.every(m => gig.availability?.[m] === 'Available');
    const unavailableMembers = bandMembers.filter(m => gig.availability?.[m] === 'Unavailable');
    const pendingMembers = bandMembers.filter(m => !gig.availability?.[m] || gig.availability?.[m] === 'Pending');
    const needsDep = unavailableMembers.length > 0;
    const awaitingConfirmation = !allAvailable && !needsDep;

    let color = '#2196f3'; // Blue border for awaiting confirmation
    if (allAvailable) color = '#1b5e20'; 
    if (needsDep) color = '#f57f17'; 

    return (
      <div key={gig.id} style={styles.card(color)}>
        {allAvailable && <div style={styles.banner('#1b5e20', '#fff')}>✓ CONFIRMED 🤘</div>}
        {needsDep && <div style={styles.banner('#f57f17', '#000')}>⚠️ UNAVAILABLE: {unavailableMembers.join(', ')}</div>}
        {awaitingConfirmation && <div style={styles.banner('#2196f3', '#fff')}>⏳ AWAITING CONFIRMATION: {pendingMembers.join(', ')}</div>}
        
        <h3 style={{ margin: '0 0 10px 0', fontSize: '1.4em', color: '#fff' }}>{gig.venue}</h3>
        <p style={{ color: '#aaa', margin: '0 0 15px 0' }}>📅 {new Date(gig.date).toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })} {gig.startTime && ` ⏰ ${gig.startTime}`}</p>
        {gig.pay && <p style={{ margin: '5px 0' }}>💰 <strong>Pay:</strong> {gig.pay}</p>}
        {gig.details && <p style={{ margin: '5px 0' }}>ℹ️ <strong>Details:</strong> {gig.details}</p>}
        
        <div style={{marginTop: '15px'}}>
          <strong>Band Availability:</strong>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '5px' }}>
            {bandMembers.map(m => {
              const status = gig.availability?.[m] || 'Pending';
              return (
                <div key={m} onClick={() => m === currentUser ? updateAvailability(gig.id, status) : null} style={styles.badge(status)}>
                  {m}: {status}
                </div>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '15px', paddingTop: '12px', borderTop: '1px solid #333' }}>
          <button style={{ ...styles.actionButton, position: 'static' }} onClick={() => handleEditClick(gig)}>Edit</button>
          <button style={{ ...styles.actionButton, position: 'static' }} onClick={() => deleteGig(gig.id)}>Delete</button>
        </div>
      </div>
    );
  };

  // --- LOGIN SCREEN ---
  if (!currentUser) {
    return (
      <div style={styles.container}>
        <div style={{ maxWidth: '400px', margin: '50px auto', textAlign: 'center' }}>
          <img src={logo} alt="CrossFire" style={{ height: '250px', objectFit: 'contain', marginBottom: '20px' }} />
          <h1 style={{ color: '#fff', marginTop: '0' }}>Band Hub</h1>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '15px', marginTop: '20px' }}>
            {bandMembers.map(m => <button key={m} style={styles.button} onClick={() => handleLogin(m)}>{m}</button>)}
          </div>
        </div>
      </div>
    );
  }

  // --- CHECK IF NEW GIG HAS CONFLICTS ---
  const conflictsOnNewGigDate = blackouts.filter(b => {
    const sDate = b.startDate || b.date; 
    const eDate = b.endDate || b.date;
    return newGig.date >= sDate && newGig.date <= eDate;
  });

  // --- SEPARATE ACTIVE SONGS vs IDEAS (Sorted by votes) ---
  const activeSongs = songs.filter(s => s.status === 'Active').sort((a, b) => a.title.localeCompare(b.title));
  const ideaSongs = songs
    .filter(s => s.status === 'Idea' || !s.status)
    .sort((a, b) => (b.votes?.length || 0) - (a.votes?.length || 0)); 

  // --- MAIN APP ---
  return (
    <div style={styles.container}>
      {/* HEADER */}
      <div style={{ ...styles.header, position: 'relative', minHeight: '90px' }}>
        <div style={{ width: '120px' }}>
          <img 
            src={logo} 
            alt="CrossFire Logo" 
            style={{ 
              height: '190px', 
              objectFit: 'contain', 
              position: 'absolute', 
              top: '-40px', 
              left: '5px', 
              zIndex: 50,
              pointerEvents: 'none' 
            }} 
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
          <span style={{ fontSize: '0.9em' }}><strong>{currentUser}</strong></span>
          <button style={{...styles.actionButton, position: 'static', top: 'auto'}} onClick={handleLogout}>Switch</button>
        </div>
      </div>

      {/* TAB NAVIGATION */}
      <div style={styles.navBar}>
        <button style={styles.navBtn(activeTab === 'gigs')} onClick={() => setActiveTab('gigs')}>🎸 Gigs</button>
        <button style={styles.navBtn(activeTab === 'past')} onClick={() => setActiveTab('past')}>🕰️ Past</button>
        <button style={styles.navBtn(activeTab === 'calendar')} onClick={() => setActiveTab('calendar')}>📅 Calendar</button>
        <button style={styles.navBtn(activeTab === 'songs')} onClick={() => setActiveTab('songs')}>🎵 Setlist</button>
        <button style={styles.navBtn(activeTab === 'docs')} onClick={() => setActiveTab('docs')}>📄 Docs</button>
      </div>

      {/* VIEW: CALENDAR */}
      {activeTab === 'calendar' && (
        <>
          <div style={styles.form}>
            <h3>Block Out Dates</h3>
            <p style={{fontSize: '0.9em', color: '#aaa', marginTop: 0}}>Are you on holiday or working? Block the dates so we don't accidentally take a booking.</p>
            <form onSubmit={handleAddBlackout} style={styles.inputGroup}>
              <div style={{ display: 'flex', flex: 1, gap: '10px', minWidth: '100%' }}>
                <div style={{flex: 1}}>
                  <label style={{fontSize: '0.8em', color: '#888'}}>Start Date</label>
                  <input type="date" style={styles.input} value={newBlackout.startDate} onChange={e => setNewBlackout({...newBlackout, startDate: e.target.value})} required />
                </div>
                <div style={{flex: 1}}>
                  <label style={{fontSize: '0.8em', color: '#888'}}>End Date (Optional)</label>
                  <input type="date" style={styles.input} value={newBlackout.endDate} onChange={e => setNewBlackout({...newBlackout, endDate: e.target.value})} />
                </div>
              </div>
              <input type="text" placeholder="Reason (e.g., Holiday, Work)" style={styles.flexInput} value={newBlackout.reason} onChange={e => setNewBlackout({...newBlackout, reason: e.target.value})} />
              <button type="submit" style={{...styles.button, flex: 1, marginTop: '10px', backgroundColor: '#f57f17', color: '#000'}}>Mark Unavailable</button>
            </form>
          </div>

          <div style={{ backgroundColor: 'white', padding: '20px', borderRadius: '8px', color: 'black' }}>
            <Calendar tileContent={({ date, view }) => {
              if (view === 'month') {
                const localDate = new Date(date.getTime() - (date.getTimezoneOffset() * 60000)).toISOString().split('T')[0];
                
                // Show Gigs
                const dayGigs = gigs.filter(g => g.date === localDate);
                const gigDisplay = dayGigs.length > 0 ? dayGigs.map(g => <div key={g.id} style={{ fontSize: '10px', color: '#1b5e20', marginTop: '2px', fontWeight: 'bold' }}>🎸 {g.venue}</div>) : null;
                
                // Show Blackouts
                const dayBlackouts = blackouts.filter(b => {
                  const sDate = b.startDate || b.date;
                  const eDate = b.endDate || b.date;
                  return localDate >= sDate && localDate <= eDate;
                });
                
                const blackoutDisplay = dayBlackouts.length > 0 ? dayBlackouts.map(b => (
                  <div key={b.id} onClick={() => currentUser === b.member ? deleteBlackout(b.id) : null} style={{ fontSize: '10px', color: '#d32f2f', marginTop: '2px', fontWeight: 'bold', cursor: currentUser === b.member ? 'pointer' : 'default' }}>
                    🚫 {b.member}
                  </div>
                )) : null;

                return <div>{gigDisplay}{blackoutDisplay}</div>;
              }
              return null;
            }} />
          </div>
        </>
      )}

      {/* VIEW: SETLIST IDEAS */}
      {activeTab === 'songs' && (
        <>
          <div style={styles.form}>
            <h3>Add to Song Database</h3>
            <form onSubmit={handleAddSong} style={styles.inputGroup}>
              <input type="text" placeholder="Song Title" style={styles.flexInput} value={newSong.title} onChange={e => setNewSong({...newSong, title: e.target.value})} required />
              <input type="text" placeholder="Original Artist" style={styles.flexInput} value={newSong.artist} onChange={e => setNewSong({...newSong, artist: e.target.value})} />
              <select style={styles.input} value={newSong.status} onChange={e => setNewSong({...newSong, status: e.target.value})}>
                <option value="Idea">Song Idea (Pitch to the band)</option>
                <option value="Active">Active Repertoire (We can play this)</option>
              </select>
              <button type="submit" style={{...styles.button, flex: 1, marginTop: '10px'}}>Add Song</button>
            </form>
          </div>
          
          <h2>Song Ideas ({ideaSongs.length})</h2>
          {ideaSongs.length === 0 && <p style={{color: '#aaa'}}>No song ideas pitched yet.</p>}
          {ideaSongs.map(song => {
            const votes = song.votes || [];
            const noVotes = song.noVotes || [];
            const hasVotedYes = votes.includes(currentUser);
            const hasVotedNo = noVotes.includes(currentUser);
            
            return (
              <div key={song.id} style={styles.card('#2196f3')}>
                <button style={{...styles.actionButton, right: '20px'}} onClick={() => deleteSong(song.id)}>Delete</button>
                <h3 style={{ margin: '0 0 5px 0' }}>{song.title} <span style={{fontSize: '0.7em', color: '#888'}}>by {song.artist}</span></h3>
                <p style={{ margin: 0, fontSize: '0.9em', color: '#aaa' }}>Suggested by: {song.suggestedBy}</p>
                
                {/* Voting Section */}
                <div style={{ marginTop: '15px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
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

                  {votes.length > 0 && (
                    <span style={{fontSize: '0.8em', color: '#888'}}>
                      ✅ Yes: {votes.join(', ')}
                    </span>
                  )}
                  {noVotes.length > 0 && (
                    <span style={{fontSize: '0.8em', color: '#888'}}>
                      ❌ No: {noVotes.join(', ')}
                    </span>
                  )}
                </div>

                {/* NEW: Final Decision Buttons (Appears at 4 votes) */}
                {votes.length >= 4 && (
                  <div style={{ marginTop: '15px', display: 'flex', gap: '10px' }}>
                    <button 
                      onClick={() => handleAddToSet(song)}
                      style={{ flex: 1, backgroundColor: '#1b5e20', color: 'white', padding: '10px', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                    >
                      Song learnt, add to set
                    </button>
                    <button 
                      onClick={() => handleRejectSong(song.id, song.title)}
                      style={{ flex: 1, backgroundColor: '#d32f2f', color: 'white', padding: '10px', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                    >
                      Does not work, delete
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          <h2>Current Repertoire ({activeSongs.length})</h2>
          {activeSongs.length === 0 && <p style={{color: '#aaa'}}>No active songs added yet.</p>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '15px', marginBottom: '30px' }}>
            {activeSongs.map(song => (
              <div key={song.id} style={{...styles.card('#4caf50'), marginBottom: 0, padding: '15px'}}>
                <button style={{...styles.actionButton, right: '10px', top: '10px', padding: '2px 5px'}} onClick={() => deleteSong(song.id)}>✕</button>
                <h4 style={{ margin: '0 0 5px 0', fontSize: '1.1em' }}>{song.title}</h4>
                <p style={{ margin: 0, fontSize: '0.8em', color: '#aaa' }}>{song.artist}</p>
              </div>
            ))}
          </div>
        </>
      )}

      {/* VIEW: BAND DOCS */}
      {activeTab === 'docs' && (
        <>
          <div style={styles.form}>
            <h3>Upload PAT / PLI Certificate</h3>
            <form onSubmit={handleFileUpload}>
              <select style={styles.input} value={docType} onChange={e => setDocType(e.target.value)}>
                <option>PLI Certificate</option>
                <option>PAT Testing Results</option>
                <option>Stage Plot / Tech Spec</option>
                <option>Other</option>
              </select>
              <input type="file" style={styles.input} onChange={e => setUploadFile(e.target.files[0])} />
              <button type="submit" style={styles.button} disabled={isUploading}>
                {isUploading ? 'Uploading...' : 'Upload File to Band Drive'}
              </button>
            </form>
          </div>
          <h2>Saved Documents</h2>
          {documents.map(docItem => (
            <div key={docItem.id} style={styles.card('#9c27b0')}>
              <button style={{...styles.actionButton, right: '20px'}} onClick={() => deleteDocItem(docItem.id)}>Delete</button>
              <h3 style={{ margin: '0 0 5px 0' }}>{docItem.type}</h3>
              <p style={{ margin: '0 0 10px 0', fontSize: '0.9em', color: '#aaa' }}>Uploaded by {docItem.uploadedBy}</p>
              <a href={docItem.url} target="_blank" rel="noreferrer" style={{ color: '#64b5f6', textDecoration: 'none', fontWeight: 'bold' }}>
                🔗 Open Document ({docItem.name})
              </a>
            </div>
          ))}
        </>
      )}

      {/* VIEW: GIGS LIST (Upcoming) */}
      {activeTab === 'gigs' && (
        <>
          <div style={styles.form}>
            <h3>Add New Gig</h3>
            <form onSubmit={handleAddGig}>
              <div style={styles.inputGroup}>
                <input type="date" style={styles.flexInput} value={newGig.date} onChange={(e) => setNewGig({...newGig, date: e.target.value})} required />
                <input type="time" style={styles.flexInput} value={newGig.startTime} onChange={(e) => setNewGig({...newGig, startTime: e.target.value})} />
              </div>
              
              {/* Conflict Warning Banner */}
              {conflictsOnNewGigDate.length > 0 && (
                <div style={{ backgroundColor: '#f57f17', color: '#000', padding: '10px', borderRadius: '4px', marginTop: '5px', fontWeight: 'bold', fontSize: '0.9em' }}>
                  ⚠️ Wait! {conflictsOnNewGigDate.map(b => b.member).join(' and ')} marked this date as unavailable.
                </div>
              )}

              <select style={styles.input} value={newGig.venue} onChange={(e) => setNewGig({...newGig, venue: e.target.value})} required>
                <option value="" disabled>Select a venue...</option>
                {popularVenues.map(v => <option key={v} value={v}>{v}</option>)}
              </select>
              {newGig.venue === "Other/Custom Venue..." && <input type="text" placeholder="Custom Venue Name" style={styles.input} value={newGig.customVenue} onChange={(e) => setNewGig({...newGig, customVenue: e.target.value})} />}
              <input type="text" placeholder="Pay (e.g., £300)" style={styles.input} value={newGig.pay} onChange={(e) => setNewGig({...newGig, pay: e.target.value})} />
              <input type="text" placeholder="Details (e.g., Load in at 6pm)" style={styles.input} value={newGig.details} onChange={(e) => setNewGig({...newGig, details: e.target.value})} />
              <button type="submit" style={styles.button}>Add Gig & Notify Band</button>
            </form>
          </div>

          <h2>Upcoming Gigs</h2>
          {upcomingGigs.length === 0 ? <p>No upcoming gigs booked yet.</p> : null}
          {upcomingGigs.map(renderGigCard)}
        </>
      )}

      {/* VIEW: PAST GIGS */}
      {activeTab === 'past' && (
        <>
          <h2>Past Gigs</h2>
          {pastGigs.length === 0 ? <p>No past gigs recorded yet.</p> : null}
          {pastGigs.map(renderGigCard)}
        </>
      )}
      
    </div>
  );
};

export default App;