export function registerGlobalNetworkRoutes(app, { admin, requireFirebaseUser, rateLimit }) {
  const db = admin.firestore();
  const locationRateLimit = rateLimit({ name: 'network-location-share', maxRequests: 12, windowMs: 60_000 });

  app.get('/api/network/health', (_req, res) => {
    res.json({
      ok: true,
      presence: 'firestore-realtime',
      locations: 'explicit-consent-only',
      signaling: 'firestore-webrtc'
    });
  });

  app.get('/api/network/locations', requireFirebaseUser,
    rateLimit({ name: 'network-location-list', maxRequests: 30, windowMs: 60_000 }),
    async (_req, res) => {
      try {
        const snapshot = await db.collection('networkLocations')
          .where('consented', '==', true)
          .where('discoverable', '==', true)
          .limit(100)
          .get();
        const locations = await Promise.all(snapshot.docs.map(async item => {
          const data = item.data() || {};
          const profile = await db.collection('networkMembers').doc(item.id).get();
          if (!profile.exists || profile.data()?.discoverable !== true || data.consented !== true) return null;
          const updatedAt = data.updatedAt?.toMillis?.() || 0;
          if (!updatedAt || Date.now() - updatedAt > 7 * 24 * 60 * 60 * 1000) return null;
          return {
            id: item.id,
            displayName: String(data.displayName || profile.data()?.displayName || 'عضو في العوامي').slice(0, 60),
            latitude: Number(data.latitude),
            longitude: Number(data.longitude),
            updatedAt
          };
        }));
        return res.json({ locations: locations.filter(item =>
          item && Number.isFinite(item.latitude) && Number.isFinite(item.longitude)
          && item.latitude >= -90 && item.latitude <= 90
          && item.longitude >= -180 && item.longitude <= 180
        ) });
      } catch (error) {
        console.error('NETWORK LOCATION LIST ERROR:', error?.message || error);
        return res.status(500).json({ error: 'LOCATION_LIST_FAILED' });
      }
    });

  app.get('/api/network/location/me', requireFirebaseUser, async (req, res) => {
    try {
      const snap = await db.collection('networkLocations').doc(req.user.uid).get();
      return res.json({ shared: snap.exists && snap.data()?.consented === true });
    } catch (error) {
      console.error('NETWORK LOCATION STATUS ERROR:', error?.message || error);
      return res.status(500).json({ error: 'LOCATION_STATUS_FAILED' });
    }
  });

  app.post('/api/network/location', requireFirebaseUser, locationRateLimit, async (req, res) => {
    try {
      const latitude = Number(req.body?.latitude);
      const longitude = Number(req.body?.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
        || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        return res.status(400).json({ error: 'INVALID_COORDINATES' });
      }

      const uid = req.user.uid;
      const profileRef = db.collection('networkMembers').doc(uid);
      const profileSnap = await profileRef.get();
      const profile = profileSnap.exists ? profileSnap.data() || {} : null;
      if (!profile || profile.discoverable !== true) {
        return res.status(403).json({
          error: 'NETWORK_PROFILE_NOT_PUBLIC',
          message: 'فعّل ظهور ملفك في شبكة العوامي قبل مشاركة موقعك التقريبي.'
        });
      }

      // The server, not the browser, enforces coarse precision (~11 km at the equator).
      const coarseLatitude = Math.round(latitude * 10) / 10;
      const coarseLongitude = Math.round(longitude * 10) / 10;
      const ref = db.collection('networkLocations').doc(uid);
      await ref.set({
        userId: uid,
        displayName: String(profile.displayName || 'عضو في العوامي').slice(0, 60),
        latitude: coarseLatitude,
        longitude: coarseLongitude,
        precision: 'coarse-0.1-degree',
        discoverable: true,
        consented: true,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      });

      return res.status(200).json({
        shared: true,
        approximate: true,
        precision: 'تقريبًا ضمن نطاق 11 كم عند خط الاستواء، وقد يختلف حسب المكان.'
      });
    } catch (error) {
      console.error('NETWORK LOCATION SHARE ERROR:', error?.message || error);
      return res.status(500).json({ error: 'LOCATION_SHARE_FAILED' });
    }
  });

  app.delete('/api/network/location', requireFirebaseUser, locationRateLimit, async (req, res) => {
    try {
      await db.collection('networkLocations').doc(req.user.uid).delete();
      return res.status(200).json({ shared: false });
    } catch (error) {
      console.error('NETWORK LOCATION STOP ERROR:', error?.message || error);
      return res.status(500).json({ error: 'LOCATION_STOP_FAILED' });
    }
  });
}
