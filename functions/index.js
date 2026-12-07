const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
admin.initializeApp();

const BAND_NAMES = {
  "dirty-pop": "Dirty Pop",
  "cult-fiction": "Cult Fiction",
  "long-pockets": "Long Pockets"
};

const APP_URL = "https://newband-calendar.web.app";

async function getTokensForBand(bandId, excludeMemberName = null) {
  const db = admin.firestore();
  const [usersSnap, tokensSnap] = await Promise.all([
    db.collection("users").get(),
    db.collection("fcmTokens").get()
  ]);

  // 1. Find all member names assigned to this band
  const bandMembers = new Set();
  usersSnap.forEach((doc) => {
    const u = doc.data();
    const bands = Array.isArray(u.bands) ? u.bands : [];
    if (u.name && bands.includes(bandId)) {
      if (!excludeMemberName || u.name !== excludeMemberName) {
        bandMembers.add(u.name);
      }
    }
  });

  // 2. Collect FCM tokens belonging to those members
  const tokenSet = new Set();
  tokensSnap.forEach((doc) => {
    const data = doc.data();
    if (data.token && bandMembers.has(data.member)) {
      tokenSet.add(data.token);
    }
  });

  // Fallback: check any legacy fcmTokens arrays stored directly on users
  usersSnap.forEach((doc) => {
    const u = doc.data();
    if (!u.name || !bandMembers.has(u.name)) return;
    if (Array.isArray(u.fcmTokens)) u.fcmTokens.forEach((t) => tokenSet.add(t));
    if (u.fcmToken) tokenSet.add(u.fcmToken);
  });

  return Array.from(tokenSet);
}

exports.notifyBandOnNewGig = functions.firestore
  .document("gigs/{gigId}")
  .onCreate(async (snap) => {
    const newGig = snap.data();
    const bandId = newGig.bandId || "dirty-pop";
    const bandName = BAND_NAMES[bandId] || "Band";

    try {
      const tokens = await getTokensForBand(bandId, newGig.addedByUserId);

      if (tokens.length > 0) {
        const venueName = newGig.venue || newGig.customVenue || "TBA";
        const response = await admin.messaging().sendEachForMulticast({
          notification: {
            title: `New ${bandName} Gig Enquiry! 🎸`,
            body: `${venueName} on ${newGig.date}. Open the app to mark your availability.`
          },
          webpush: {
            fcmOptions: { link: APP_URL }
          },
          tokens
        });
        console.log(`[${bandName}] New gig pushed: ${response.successCount} ok, ${response.failureCount} failed.`);
      } else {
        console.log(`[${bandName}] No other band members have registered tokens yet.`);
      }
    } catch (error) {
      console.error("Error sending new gig push notifications:", error);
    }
  });

exports.remindUnansweredGigs = functions.pubsub
  .schedule("every 1 hours")
  .timeZone("Europe/London")
  .onRun(async () => {
    const now = Date.now();
    const twentyFourHoursAgo = now - 24 * 60 * 60 * 1000;
    const fortyEightHoursAgo = now - 48 * 60 * 60 * 1000;
    const todayStr = new Date().toISOString().split("T")[0];
    const db = admin.firestore();

    try {
      const [gigsSnapshot, tokensSnapshot] = await Promise.all([
        db.collection("gigs").get(),
        db.collection("fcmTokens").get()
      ]);

      const memberTokens = {};
      tokensSnapshot.forEach((doc) => {
        const data = doc.data();
        if (!data.member || !data.token) return;
        if (!memberTokens[data.member]) memberTokens[data.member] = new Set();
        memberTokens[data.member].add(data.token);
      });

      for (const gigDoc of gigsSnapshot.docs) {
        const gig = gigDoc.data();
        if (gig.declined) continue;

        const bandId = gig.bandId || "dirty-pop";
        const bandName = BAND_NAMES[bandId] || "Band";
        const availability = gig.availability || {};
        const hasUnavailable = Object.values(availability).includes("Unavailable");

        // Auto-archive upcoming enquiries 48 hours after someone marks Unavailable
        if (hasUnavailable && (!gig.date || gig.date >= todayStr)) {
          if (!gig.unavailableSince) {
            await gigDoc.ref.update({ unavailableSince: now });
          } else if (gig.unavailableSince <= fortyEightHoursAgo) {
            await gigDoc.ref.update({
              declined: true,
              declinedAt: now
            });
            console.log(`[${bandName}] Auto-archived declined gig: ${gig.venue} (${gig.date})`);
          }
          continue;
        }

        if (gig.reminderSent) continue;
        if (gig.date && gig.date < todayStr) continue;
        if (gigDoc.createTime.toMillis() > twentyFourHoursAgo) continue;

        const pendingMembers = Object.keys(availability).filter(
          (member) => availability[member] === "Pending"
        );
        if (pendingMembers.length === 0) continue;

        const tokensToNotify = Array.from(
          new Set(
            pendingMembers.flatMap((m) => Array.from(memberTokens[m] || []))
          )
        );

        if (tokensToNotify.length > 0) {
          const venueName = gig.venue || gig.customVenue || "TBA";
          const response = await admin.messaging().sendEachForMulticast({
            notification: {
              title: `${bandName} Gig Reminder 🎸`,
              body: `Still waiting on your availability for ${venueName} on ${gig.date}.`
            },
            webpush: {
              fcmOptions: { link: APP_URL }
            },
            tokens: tokensToNotify
          });
          console.log(`[${bandName}] Reminder sent for ${venueName}: ${response.successCount} ok.`);
        }

        await gigDoc.ref.update({ reminderSent: true });
      }
    } catch (error) {
      console.error("Error running gig reminders:", error);
    }
  });

exports.notifyBandOnGigConfirmed = functions.firestore
  .document("gigs/{gigId}")
  .onUpdate(async (change) => {
    const before = change.before.data();
    const after = change.after.data();
    const bandId = after.bandId || "dirty-pop";
    const bandName = BAND_NAMES[bandId] || "Band";

    const beforeStatuses = Object.values(before.availability || {});
    const afterStatuses = Object.values(after.availability || {});

    // 1. Track or clear the 48-hour auto-archive timer when someone marks Unavailable
    const hasUnavailable = afterStatuses.includes("Unavailable");
    if (hasUnavailable && !after.unavailableSince) {
      await change.after.ref.update({ unavailableSince: Date.now() });
    } else if (!hasUnavailable && after.unavailableSince) {
      await change.after.ref.update({
        unavailableSince: admin.firestore.FieldValue.delete()
      });
    }

    // 2. Notify all members in that band if this update just confirmed the gig
    const wasConfirmed = beforeStatuses.length > 0 && beforeStatuses.every((s) => s === "Available");
    const isConfirmed = afterStatuses.length > 0 && afterStatuses.every((s) => s === "Available");

    if (!wasConfirmed && isConfirmed) {
      try {
        const tokens = await getTokensForBand(bandId);

        if (tokens.length > 0) {
          const venueName = after.venue || after.customVenue || "TBA";
          const response = await admin.messaging().sendEachForMulticast({
            notification: {
              title: `${bandName} Gig Confirmed! 🤘`,
              body: `Everyone is available for ${venueName} on ${after.date}. It's in the diary!`
            },
            webpush: {
              fcmOptions: { link: APP_URL }
            },
            tokens
          });
          console.log(`[${bandName}] Confirmed gig pushed: ${response.successCount} ok, ${response.failureCount} failed.`);
        }
      } catch (error) {
        console.error("Error sending confirmed gig notifications:", error);
      }
    }
  });