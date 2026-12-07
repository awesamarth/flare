import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
  type LayoutRectangle,
} from 'react-native';
import {
  Camera,
  ImageSource,
  Layer,
  Map,
  Marker,
  type CameraRef,
  type MapRef,
} from '@maplibre/maplibre-react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../components/Icon';
import { BORDER, Button, IconButton, TopBar } from '../components/ui';
import { searchPlaces, type Place } from '../services/places';
import { formatAgo, shortAddress } from '../lib/time';
import { recentEnough, STALE_MS } from '../lib/useGroupRadar';
import { useNow } from '../lib/useNow';
import type { ScreenProps } from '../navigation/types';
import {
  clearEventMap,
  loadEventMap,
  normalizeFileUri,
  setEventMap,
} from '../services/eventmap';
import {
  deleteSavedArea,
  initMaps,
  listSavedAreas,
  MAP_STYLE,
  resumeSavedArea,
  saveAreaOffline,
  type SavedArea,
} from '../services/maps';
import { useGroups, type LngLatQuad } from '../state/groups';
import { useProfile } from '../state/profile';
import { useRuntime } from '../state/runtime';
import { fonts, hardShadow, palette, textOn, type, useTheme } from '../theme';
import { ask } from '../lib/ask';

const SAVE_RADIUS_M = 2000;
const OVERLAY_OPACITY = 0.85;

type Calibration = {
  base64: string;
  mime: string;
  uri: string;
  aspect: number;
};

export function MapScreen({ navigation, route }: ScreenProps<'Map'>) {
  const { groupId, focus } = route.params;
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const now = useNow(5000);
  const group = useGroups(s => (groupId ? s.groups[groupId] : undefined));
  const position = useRuntime(s => s.position);
  const cameraRef = useRef<CameraRef>(null);
  const mapRef = useRef<MapRef>(null);
  const [mapBox, setMapBox] = useState<LayoutRectangle | null>(null);
  const [calibrating, setCalibrating] = useState<Calibration | null>(null);
  const [showEventMap, setShowEventMap] = useState(true);
  const [busy, setBusy] = useState(false);
  const eventMap = group?.eventMap ?? null;
  const isAdmin = !!group?.isAdmin;
  const myAddress = useProfile(s => s.address);

  const [areas, setAreas] = useState<SavedArea[]>([]);
  const [progress, setProgress] = useState<number | null>(null);

  // Venue search: find a place by name and save its map from home.
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [results, setResults] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [target, setTarget] = useState<Place | null>(null);
  /** A tapped spot waiting to become the meeting point. */
  const [pick, setPick] = useState<{ lat: number; lon: number } | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (!searchOpen || q.length < 3) {
      setResults([]);
      setSearching(false);
      setSearchError(null);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    const timer = setTimeout(() => {
      searchPlaces(q, position ?? undefined, controller.signal)
        .then(found => {
          setResults(found);
          setSearchError(
            found.length ? null : 'Nothing found. Try the full name.',
          );
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setResults([]);
            setSearchError(
              'Search needs internet. Try again on Wi-Fi or data.',
            );
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setSearching(false);
          }
        });
    }, 450);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // Only the query re-runs a search, not every GPS update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, searchOpen]);

  // Map taps, handled on finger-up. MapLibre's own onPress waits out the
  // double-tap timeout (~300 ms) first, which made the pin feel laggy.
  const mapWrapRef = useRef<View>(null);
  const mapOrigin = useRef({ x: 0, y: 0 });
  const touch = useRef<{ x: number; y: number; at: number } | null>(null);
  const lastTap = useRef<{
    x: number;
    y: number;
    at: number;
    before: { lat: number; lon: number } | null;
  } | null>(null);
  const markerTouched = useRef(false);
  const markerPressIn = () => {
    markerTouched.current = true;
  };

  const onMapTouchStart = (e: GestureResponderEvent) => {
    const { touches, pageX, pageY } = e.nativeEvent;
    // A second finger means pinch or rotate, never a tap.
    touch.current =
      touches.length === 1 ? { x: pageX, y: pageY, at: Date.now() } : null;
  };
  const onMapTouchMove = (e: GestureResponderEvent) => {
    const t = touch.current;
    const { pageX, pageY, touches } = e.nativeEvent;
    if (
      t &&
      (touches.length > 1 || Math.hypot(pageX - t.x, pageY - t.y) > 10)
    ) {
      touch.current = null; // a pan
    }
  };
  const onMapTouchEnd = (e: GestureResponderEvent) => {
    const t = touch.current;
    touch.current = null;
    const onMarker = markerTouched.current;
    markerTouched.current = false;
    if (!t || onMarker || Date.now() - t.at > 500) {
      return;
    }
    if (searchOpen) {
      // A tap on the map closes the search first.
      Keyboard.dismiss();
      setSearchOpen(false);
      return;
    }
    if (!groupId || calibrating) {
      return;
    }
    const { pageX, pageY } = e.nativeEvent;
    const now_ = Date.now();
    const prev = lastTap.current;
    if (
      prev &&
      now_ - prev.at < 300 &&
      Math.hypot(pageX - prev.x, pageY - prev.y) < 40
    ) {
      // Second tap of a double-tap: that's MapLibre's zoom, not a pick.
      lastTap.current = null;
      setPick(prev.before);
      return;
    }
    lastTap.current = { x: pageX, y: pageY, at: now_, before: pick };
    mapRef.current
      ?.unproject([pageX - mapOrigin.current.x, pageY - mapOrigin.current.y])
      .then(([lon, lat]) => setPick({ lat, lon }))
      .catch(() => {});
  };

  const pickPlace = (place: Place) => {
    Keyboard.dismiss();
    setSearchOpen(false);
    setQuery(place.name);
    setTarget(place);
    cameraRef.current?.easeTo({
      center: [place.lon, place.lat],
      zoom: 14.5,
      duration: 600,
    });
  };

  const clearTarget = () => {
    Keyboard.dismiss();
    setSearchOpen(false);
    setQuery('');
    setTarget(null);
    if (position) {
      cameraRef.current?.easeTo({
        center: [position.lon, position.lat],
        zoom: 16,
        duration: 400,
      });
    }
  };

  const refreshAreas = useCallback(() => {
    listSavedAreas()
      .then(setAreas)
      .catch(() => {});
  }, []);

  useEffect(() => {
    initMaps();
    refreshAreas();
  }, [refreshAreas]);

  // Missing image bytes? Ask again whenever the map is opened.
  useEffect(() => {
    if (groupId && eventMap && !eventMap.uri) {
      loadEventMap(groupId).catch(() => {});
    }
  }, [groupId, eventMap]);

  /** Where the image sits on screen while calibrating (inside the map view). */
  const overlayRect = (() => {
    if (!calibrating || !mapBox) {
      return null;
    }
    const pad = 24;
    let width = mapBox.width - pad * 2;
    let height = width / calibrating.aspect;
    if (height > mapBox.height - pad * 2) {
      height = mapBox.height - pad * 2;
      width = height * calibrating.aspect;
    }
    return {
      left: (mapBox.width - width) / 2,
      top: (mapBox.height - height) / 2,
      width,
      height,
    };
  })();

  const pickEventMap = async () => {
    const result = await launchImageLibrary({
      mediaType: 'photo',
      maxWidth: 1800,
      maxHeight: 1800,
      quality: 0.7,
      includeBase64: true,
    });
    const asset = result.assets?.[0];
    if (result.didCancel || !asset?.base64 || !asset.uri) {
      if (result.errorMessage) {
        ask("Couldn't get the image", result.errorMessage);
      }
      return;
    }
    setShowEventMap(true);
    setCalibrating({
      base64: asset.base64,
      mime: asset.type === 'image/png' ? 'image/png' : 'image/jpeg',
      uri: asset.uri,
      aspect: asset.width && asset.height ? asset.width / asset.height : 1,
    });
  };

  const lockCalibration = async () => {
    if (!calibrating || !overlayRect || !mapRef.current || !groupId) {
      return;
    }
    setBusy(true);
    try {
      const { left, top, width, height } = overlayRect;
      const map = mapRef.current;
      const corners = (await Promise.all([
        map.unproject([left, top]),
        map.unproject([left + width, top]),
        map.unproject([left + width, top + height]),
        map.unproject([left, top + height]),
      ])) as LngLatQuad;
      await setEventMap(groupId, calibrating.base64, calibrating.mime, corners);
      setCalibrating(null);
    } catch (error) {
      ask(
        "Couldn't pin the event map",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(false);
    }
  };

  const confirmRemoveEventMap = () =>
    groupId &&
    ask(
      'Remove the event map?',
      'It will be removed for everyone in the group.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () =>
            clearEventMap(groupId).catch(e =>
              ask(
                "Couldn't remove",
                e instanceof Error ? e.message : String(e),
              ),
            ),
        },
      ],
    );

  const here = position
    ? areas.filter(
        ({ bounds: [w, s, e, n] }) =>
          position.lon >= w &&
          position.lon <= e &&
          position.lat >= s &&
          position.lat <= n,
      )
    : [];
  const insideSaved = here.some(a => a.complete);
  const targetSaved =
    !!target &&
    areas.some(
      ({ bounds: [w, s, e, n], complete }) =>
        complete &&
        target.lon >= w &&
        target.lon <= e &&
        target.lat >= s &&
        target.lat <= n,
    );
  const unfinished = !insideSaved ? here.find(a => !a.complete) : undefined;

  const resume = async (area: SavedArea) => {
    setProgress(area.percentage);
    try {
      await resumeSavedArea(area.id, pct => setProgress(pct));
      ask('Saved for offline', 'The map will open here without signal.');
    } catch (error) {
      ask(
        "Couldn't finish",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setProgress(null);
      refreshAreas();
    }
  };

  const save = async (place?: Place) => {
    const at = place ?? position;
    if (!at) {
      return;
    }
    setProgress(0);
    try {
      const result = await saveAreaOffline(
        place ? place.name : group ? `${group.name} area` : 'Saved area',
        at.lat,
        at.lon,
        SAVE_RADIUS_M,
        pct => setProgress(pct),
      );
      ask(
        'Saved for offline',
        `${result.tiles} map tiles around ${
          place ? place.name : 'you'
        }, zoom up to ${
          result.maxZoom
        }. The map will open there without signal.`,
      );
    } catch (error) {
      ask(
        "Couldn't save the map",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setProgress(null);
      refreshAreas();
    }
  };

  const confirmDelete = (area: SavedArea) =>
    ask('Delete offline map?', area.name, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          deleteSavedArea(area.id)
            .then(refreshAreas)
            .catch(() => {}),
      },
    ]);

  const members = Object.values(group?.members ?? {}).filter(
    m => m.loc && recentEnough(m.loc.ts, now),
  );
  const meet = group?.meet;
  const start = focus ?? position ?? members[0]?.loc ?? meet ?? undefined;

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <TopBar
        title={group?.name ?? 'Map'}
        subtitle={
          calibrating
            ? 'Lining up the event map'
            : 'Map · works offline once saved'
        }
        onBack={() => navigation.goBack()}
      />
      <View
        style={[styles.flex, styles.mapFrame, { borderColor: theme.ink }]}
        onLayout={e => setMapBox(e.nativeEvent.layout)}
      >
        <View
          ref={mapWrapRef}
          style={styles.flex}
          onLayout={() =>
            mapWrapRef.current?.measure((_x, _y, _w, _h, pageX, pageY) => {
              mapOrigin.current = { x: pageX, y: pageY };
            })
          }
          onTouchStart={onMapTouchStart}
          onTouchMove={onMapTouchMove}
          onTouchEnd={onMapTouchEnd}
        >
          <Map
            ref={mapRef}
            style={styles.flex}
            mapStyle={MAP_STYLE}
            logo={false}
            attribution
            compass
            compassPosition={{ top: 76, left: 12 }}
            touchPitch={false}
          >
            {eventMap?.uri && showEventMap && !calibrating ? (
              <ImageSource
                id="eventmap"
                url={normalizeFileUri(eventMap.uri)}
                coordinates={eventMap.corners}
              >
                <Layer
                  id="eventmap-layer"
                  type="raster"
                  paint={{ 'raster-opacity': OVERLAY_OPACITY }}
                />
              </ImageSource>
            ) : null}

            <Camera
              ref={cameraRef}
              initialViewState={
                start
                  ? { center: [start.lon, start.lat], zoom: 16 }
                  : { zoom: 2 }
              }
            />

            {meet ? (
              <Marker id="meet" lngLat={[meet.lon, meet.lat]} anchor="center">
                <Pressable
                  onPressIn={markerPressIn}
                  onPress={() =>
                    groupId && navigation.navigate('Meet', { groupId })
                  }
                  style={styles.markerWrap}
                >
                  <View style={styles.diamond} />
                  <Text style={styles.markerLabel}>{meet.label}</Text>
                </Pressable>
              </Marker>
            ) : null}

            {pick ? (
              <Marker id="pick" lngLat={[pick.lon, pick.lat]} anchor="center">
                <View style={styles.markerWrap}>
                  <View style={[styles.diamond, styles.pickDiamond]} />
                  <Text style={styles.markerLabel}>Here?</Text>
                </View>
              </Marker>
            ) : null}

            {members.map(m =>
              m.loc ? (
                <Marker
                  key={m.address}
                  id={m.address}
                  lngLat={[m.loc.lon, m.loc.lat]}
                  anchor="center"
                >
                  <Pressable
                    onPressIn={markerPressIn}
                    onPress={() =>
                      navigation.navigate('Find', {
                        address: m.address,
                        groupId,
                      })
                    }
                    style={[
                      styles.markerWrap,
                      now - m.loc.ts > STALE_MS && styles.stale,
                    ]}
                  >
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: m.color ?? theme.faint },
                        m.sos?.active && styles.dotSos,
                      ]}
                    >
                      <Text
                        style={[
                          styles.dotText,
                          { color: textOn(m.color ?? '#888888') },
                        ]}
                      >
                        {(m.name ?? '?').slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                    <Text style={styles.markerLabel}>
                      {m.name ?? shortAddress(m.address)} ·{' '}
                      {formatAgo(m.loc.ts, now)}
                    </Text>
                  </Pressable>
                </Marker>
              ) : null,
            )}

            {target ? (
              <Marker
                id="target"
                lngLat={[target.lon, target.lat]}
                anchor="bottom"
              >
                <View style={styles.markerWrap}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.targetLabel,
                      { borderColor: palette.ink },
                      hardShadow(palette.ink, 2),
                    ]}
                  >
                    {target.name}
                  </Text>
                  <View style={styles.targetStem} />
                </View>
              </Marker>
            ) : null}

            {position ? (
              <Marker
                id="me"
                lngLat={[position.lon, position.lat]}
                anchor="center"
              >
                <View style={styles.me}>
                  <View style={styles.meDot} />
                </View>
              </Marker>
            ) : null}
          </Map>
        </View>

        {!calibrating ? (
          <View style={styles.searchWrap}>
            <View
              style={[
                styles.searchBar,
                { backgroundColor: theme.surface, borderColor: theme.ink },
                hardShadow(theme.ink),
              ]}
            >
              <Icon name="search" size={18} color={theme.muted} />
              <TextInput
                value={query}
                onChangeText={text => {
                  setQuery(text);
                  setSearchOpen(true);
                }}
                onFocus={() => setSearchOpen(true)}
                placeholder="Search a venue to save its map"
                placeholderTextColor={theme.faint}
                selectionColor={theme.dark ? palette.lime : palette.cobalt}
                returnKeyType="search"
                autoCorrect={false}
                style={[styles.searchInput, { color: theme.text }]}
              />
              {query || target ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  onPress={clearTarget}
                  hitSlop={10}
                >
                  <Icon name="close" size={18} color={theme.text} />
                </Pressable>
              ) : null}
            </View>
            {searchOpen && (searching || results.length || searchError) ? (
              <View
                style={[
                  styles.results,
                  { backgroundColor: theme.surface, borderColor: theme.ink },
                  hardShadow(theme.ink),
                ]}
              >
                {results.map((place, i) => (
                  <Pressable
                    key={`${place.id}-${i}`}
                    accessibilityRole="button"
                    onPress={() => pickPlace(place)}
                    style={({ pressed }) => [
                      styles.result,
                      i > 0 && { borderTopColor: theme.border },
                      i > 0 && styles.resultDivider,
                      pressed && { backgroundColor: theme.surfaceAlt },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[type.label(13, 0.02), { color: theme.text }]}
                    >
                      {place.name}
                    </Text>
                    {place.detail ? (
                      <Text
                        numberOfLines={1}
                        style={[styles.areaMeta, { color: theme.muted }]}
                      >
                        {place.detail}
                      </Text>
                    ) : null}
                  </Pressable>
                ))}
                {!results.length ? (
                  <Text
                    style={[
                      styles.result,
                      type.body(12.5),
                      { color: theme.muted },
                    ]}
                  >
                    {searching ? 'Searching…' : searchError}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}

        {groupId && !calibrating && !searchOpen && pick ? (
          <View
            style={[
              styles.pickCard,
              { backgroundColor: theme.surface, borderColor: theme.ink },
              hardShadow(theme.ink),
            ]}
          >
            <Text style={[type.label(13, 0.02), { color: theme.text }]}>
              Meeting point here?
            </Text>
            <Text style={[type.meta(11.5), { color: theme.muted }]}>
              Tap elsewhere to move it. You name it next.
            </Text>
            <View style={styles.row}>
              <Button
                label="Set it here"
                icon="pin"
                compact
                onPress={() => {
                  const at = pick;
                  setPick(null);
                  // Meet takes the map's place, so Back from it goes where
                  // the map was opened from (Home), not back to the map.
                  navigation.popTo('Meet', { groupId, at });
                }}
                style={styles.flex}
              />
              <Button
                label="Cancel"
                variant="secondary"
                compact
                onPress={() => setPick(null)}
                style={[styles.flex, styles.gap]}
              />
            </View>
          </View>
        ) : groupId && !calibrating && !searchOpen ? (
          <View
            pointerEvents="none"
            style={[
              styles.hint,
              { borderColor: palette.ink },
              hardShadow(palette.ink),
            ]}
          >
            <Text style={styles.hintTitle}>Tap anywhere</Text>
            <Text style={styles.hintBody}>to set the meeting point</Text>
          </View>
        ) : null}

        {calibrating && overlayRect ? (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Image
              source={{ uri: calibrating.uri }}
              style={[styles.calibrationImage, overlayRect]}
              resizeMode="stretch"
            />
          </View>
        ) : null}
      </View>

      {position && !calibrating && !searchOpen ? (
        <IconButton
          icon="location"
          accessibilityLabel="Center on me"
          size={46}
          onPress={() =>
            cameraRef.current?.easeTo({
              center: [position.lon, position.lat],
              zoom: 16,
              duration: 400,
            })
          }
          style={[styles.recenter, { top: insets.top + 148 }]}
        />
      ) : null}

      <View
        style={[
          styles.panel,
          {
            backgroundColor: theme.surface,
            borderColor: theme.ink,
            paddingBottom: insets.bottom + 14,
          },
        ]}
      >
        {calibrating ? (
          <>
            <Text style={[styles.panelTitle, { color: theme.text }]}>
              Line it up
            </Text>
            <Text style={[styles.panelBody, { color: theme.muted }]}>
              Drag, pinch and rotate the street map under the image until roads
              and landmarks match, then lock it. Everyone in the group gets it.
            </Text>
            <View style={styles.row}>
              <Button
                label="Lock it here"
                compact
                loading={busy}
                onPress={lockCalibration}
                style={styles.flex}
              />
              <Button
                label="Cancel"
                variant="secondary"
                compact
                disabled={busy}
                onPress={() => setCalibrating(null)}
                style={[styles.flex, styles.gap]}
              />
            </View>
          </>
        ) : (
          <>
            {groupId ? (
              <View style={[styles.eventRow, { borderColor: theme.border }]}>
                <Text
                  style={[
                    type.label(11.5, 0.03),
                    styles.flex,
                    { color: theme.text },
                  ]}
                  numberOfLines={2}
                >
                  {eventMap
                    ? eventMap.uri
                      ? `Event map by ${
                          eventMap.byName ?? shortAddress(eventMap.by)
                        }`
                      : 'Event map: fetching image from the group…'
                    : 'No event map yet'}
                </Text>
                {eventMap?.uri ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setShowEventMap(v => !v)}
                    hitSlop={8}
                  >
                    <Text style={[styles.link, { color: theme.link }]}>
                      {showEventMap ? 'Hide' : 'Show'}
                    </Text>
                  </Pressable>
                ) : null}
                {eventMap ? (
                  isAdmin || eventMap.by === myAddress ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={confirmRemoveEventMap}
                      hitSlop={8}
                    >
                      <Text style={[styles.link, { color: theme.danger }]}>
                        Remove
                      </Text>
                    </Pressable>
                  ) : null
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    onPress={pickEventMap}
                    hitSlop={8}
                  >
                    <Text style={[styles.link, { color: theme.link }]}>
                      Add
                    </Text>
                  </Pressable>
                )}
              </View>
            ) : null}
            {target ? (
              <>
                <Text style={[styles.panelTitle, { color: theme.text }]}>
                  {targetSaved
                    ? `${target.name} works offline`
                    : `Save the map around ${target.name}`}
                </Text>
                <Text style={[styles.panelBody, { color: theme.muted }]}>
                  {targetSaved
                    ? 'Saved on this phone. It opens there with no signal.'
                    : `Downloads about ${
                        SAVE_RADIUS_M / 1000
                      } km around it. Do this on Wi-Fi before the event.`}
                </Text>
                {progress !== null ? null : (
                  <View style={styles.row}>
                    <Button
                      label={targetSaved ? 'Save again' : 'Save this venue'}
                      variant={targetSaved ? 'secondary' : 'primary'}
                      compact
                      onPress={() => save(target)}
                    />
                    <Button
                      label="Back to me"
                      variant="secondary"
                      compact
                      onPress={clearTarget}
                      style={styles.gap}
                    />
                  </View>
                )}
              </>
            ) : null}
            {target ? null : (
              <>
                <Text style={[styles.panelTitle, { color: theme.text }]}>
                  {insideSaved
                    ? 'This area works offline'
                    : unfinished
                    ? `Offline map ${Math.floor(unfinished.percentage)}% saved`
                    : 'Save the map before you lose signal'}
                </Text>
                <Text style={[styles.panelBody, { color: theme.muted }]}>
                  {insideSaved
                    ? 'Streets and names around you are stored on this phone.'
                    : `Downloads about ${
                        SAVE_RADIUS_M / 1000
                      } km around you. Do this on Wi-Fi before the event.`}
                </Text>
              </>
            )}
            {progress !== null ? (
              <View
                style={[
                  styles.bar,
                  { backgroundColor: theme.surfaceAlt, borderColor: theme.ink },
                ]}
              >
                <View
                  style={[
                    styles.barFill,
                    {
                      width: `${Math.round(progress)}%`,
                      backgroundColor: palette.lime,
                    },
                  ]}
                />
              </View>
            ) : target ? null : unfinished ? (
              <Button
                label="Finish download"
                compact
                onPress={() => resume(unfinished)}
                style={styles.saveButton}
              />
            ) : (
              <Button
                label={insideSaved ? 'Save again' : 'Save this area offline'}
                variant={insideSaved ? 'secondary' : 'primary'}
                compact
                disabled={!position}
                onPress={() => save()}
                style={styles.saveButton}
              />
            )}
            {areas.map(area => (
              <Pressable
                key={area.id}
                onLongPress={() => confirmDelete(area)}
                style={[styles.area, { borderColor: theme.border }]}
              >
                <Text style={[type.label(11.5, 0.03), { color: theme.text }]}>
                  {area.name}
                </Text>
                <Text style={[styles.areaMeta, { color: theme.faint }]}>
                  {area.complete
                    ? 'Complete'
                    : `${Math.floor(area.percentage)}% saved`}
                  {area.createdAt ? ` · ${formatAgo(area.createdAt, now)}` : ''}{' '}
                  · hold to delete
                </Text>
              </Pressable>
            ))}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  mapFrame: { borderTopWidth: BORDER, borderBottomWidth: BORDER },
  markerWrap: { alignItems: 'center' },
  stale: { opacity: 0.45 },
  dot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: BORDER,
    borderColor: palette.ink,
    alignItems: 'center',
    justifyContent: 'center',
    ...hardShadow(palette.ink, 2),
  },
  dotText: { fontFamily: fonts.display, fontSize: 13 },
  markerLabel: {
    marginTop: 4,
    fontFamily: fonts.heavy,
    fontSize: 10.5,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: palette.ink,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: palette.ink,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 5,
    overflow: 'hidden',
  },
  dotSos: { borderWidth: 4, borderColor: palette.red },
  diamond: {
    width: 20,
    height: 20,
    borderWidth: BORDER,
    borderColor: palette.ink,
    backgroundColor: palette.lime,
    transform: [{ rotate: '45deg' }],
  },
  me: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: palette.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: palette.lime,
  },
  recenter: { position: 'absolute', right: 16 },
  searchWrap: { position: 'absolute', top: 12, left: 12, right: 12 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    borderWidth: BORDER,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    marginHorizontal: 8,
    paddingVertical: 10,
    fontFamily: fonts.semiBold,
    fontSize: 15,
  },
  results: {
    marginTop: 8,
    borderWidth: BORDER,
    borderRadius: 12,
    overflow: 'hidden',
  },
  result: { paddingHorizontal: 14, paddingVertical: 11 },
  resultDivider: { borderTopWidth: 1 },
  targetLabel: {
    ...type.label(12, 0.03),
    maxWidth: 200,
    color: palette.ink,
    backgroundColor: palette.lime,
    borderWidth: BORDER,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  targetStem: { width: 3, height: 14, backgroundColor: palette.ink },
  hint: {
    position: 'absolute',
    left: 14,
    bottom: 14,
    backgroundColor: palette.lime,
    borderWidth: BORDER,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    transform: [{ rotate: '-2deg' }],
  },
  pickCard: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    borderWidth: BORDER,
    borderRadius: 14,
    padding: 12,
    gap: 2,
  },
  pickDiamond: { backgroundColor: palette.pink },
  hintTitle: { ...type.display(16), color: palette.ink },
  hintBody: { ...type.label(11, 0.04), color: palette.ink, marginTop: 1 },
  panel: {
    borderTopWidth: 0,
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  panelTitle: { ...type.label(13, 0.02) },
  panelBody: { ...type.body(12.5), marginTop: 4 },
  bar: {
    marginTop: 14,
    height: 14,
    borderRadius: 5,
    borderWidth: BORDER,
    overflow: 'hidden',
  },
  barFill: { height: '100%' },
  saveButton: { marginTop: 12, alignSelf: 'flex-start' },
  area: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1.5,
  },
  areaMeta: { ...type.meta(11.5), marginTop: 2 },
  calibrationImage: {
    position: 'absolute',
    opacity: 0.6,
    borderWidth: BORDER,
    borderColor: palette.pink,
  },
  row: { flexDirection: 'row', marginTop: 12 },
  gap: { marginLeft: 10 },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingBottom: 12,
    marginBottom: 12,
    borderBottomWidth: 1.5,
  },
  link: { ...type.label(12, 0.05) },
});
