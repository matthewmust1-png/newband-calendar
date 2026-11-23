const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
admin.initializeApp();

exports.notifyBandOnNewGig = functions.firestore
  .document('gigs/{gigId}')
  .onCreate(async (snap, context) => {
    const newGig = snap.data();

    try {
      const usersSnapshot = await admin.firestore().collection('users').get();
      const tokenSet = new Set();

      usersSnapshot.forEach(doc => {
        if (doc.id === newGig.addedByUserId) return;
        const user = doc.data();

        // Support both the new array and any legacy single token
        if (Array.isArray(user.fcmTokens)) {
          user.fcmTokens.forEach(t => tokenSet.add(t));
        }
        if (user.fcmToken) {
          tokenSet.add(user.fcmToken);
        }
      });

      const tokens = Array.from(tokenSet);

      if (tokens.length > 0) {
        const venueName = newGig.venue || newGig.customVenue || "TBA";
        const message = {
          notification: {
            title: "New CrossFire Gig Added! 🎸",
            body: `We are playing at ${venueName} on ${newGig.date}. Check the app to mark your availability.`
          },
          webpush: {
            fcmOptions: {
              link: "https://crossfire-calendar.web.app"
            }
          },
          tokens: tokens 
        };

        const response = await admin.messaging().sendEachForMulticast(message);
        console.log(`Notifications pushed: ${response.successCount} succeeded, ${response.failureCount} failed.`);
      } else {
        console.log("No other band members have registered device tokens yet.");
      }
    } catch (error) {
      console.error("Error sending push notifications:", error);
    }
  });

exports.remindUnansweredGigs = functions.pubsub
  .schedule('every 1 hours')
  .timeZone('Europe/London')
  .onRun(async (context) => {
    const now = Date.now();
    const twentyFourHoursAgo = now - (24 * 60 * 60 * 1000);
    const todayStr = new Date().toISOString().split('T')[0];

    try {
      const gigsSnapshot = await admin.firestore().collection('gigs').get();
      const usersSnapshot = await admin.firestore().collection('users').get();

      const userTokens = {};
      usersSnapshot.forEach(doc => {
        const data = doc.data();
        const tokens = new Set(Array.isArray(data.fcmTokens) ? data.fcmTokens : []);
        if (data.fcmToken) tokens.add(data.fcmToken);
        userTokens[doc.id] = Array.from(tokens);
      });

      for (const gigDoc of gigsSnapshot.docs) {
        const gig = gigDoc.data();

        // Skip if already reminded, in the past, or created less than 24 hours ago
        if (gig.reminderSent) continue;
        if (gig.date && gig.date < todayStr) continue;
        if (gigDoc.createTime.toMillis() > twentyFourHoursAgo) continue;

        const availability = gig.availability || {};
        const pendingUsers = Object.keys(availability).filter(
          userId => availability[userId] === "Pending"
        );

        if (pendingUsers.length === 0) continue;

        const tokensToNotify = Array.from(
          new Set(pendingUsers.flatMap(id => userTokens[id] || []))
        );

        if (tokensToNotify.length > 0) {
          const venueName = gig.venue || gig.customVenue || "TBA";
          const response = await admin.messaging().sendEachForMulticast({
            notification: {
              title: "Gig Reminder 🎸",
              body: `Still waiting on your availability for ${venueName} on ${gig.date}.`
            },
            webpush: {
              fcmOptions: {
                link: "https://crossfire-calendar.web.app"
              }
            },
            tokens: tokensToNotify
          });
          console.log(`Reminder sent for ${venueName} (${gig.date}) to ${pendingUsers.join(", ")}: ${response.successCount} succeeded.`);
        }

        // Stamp the gig so it only nudges once
        await gigDoc.ref.update({ reminderSent: true });
      }
    } catch (error) {
      console.error("Error running gig reminders:", error);
    }
  });