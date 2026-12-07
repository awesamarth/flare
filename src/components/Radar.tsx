import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';
import { formatDistance } from '../lib/geo';
import { fonts, palette, textOn, useTheme } from '../theme';

export type RadarMember = {
  address: string;
  name: string;
  color: string;
  /** Meters from us. */
  distance: number;
  /** Degrees clockwise from true north, from us to them. */
  bearing: number;
  /** Their reported accuracy in meters (plus ours). */
  accuracy: number;
  stale: boolean;
  /** "4M AGO" when stale. */
  ageLabel?: string;
  sos: boolean;
};

const RANGES = [
  25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000, 25_000, 100_000,
];
const MARKER_R = 13;
const SHADOW = 4;

type Props = {
  size: number;
  members: RadarMember[];
  /** Facing direction; undefined means north-up with no arrow. */
  heading?: number;
  selected?: string;
  onSelect: (address: string) => void;
  /** The crew's meeting point, relative to us. */
  meet?: { distance: number; bearing: number };
  onSelectMeet?: () => void;
  /** Someone's live beacon (a call to gather), relative to us. */
  beacon?: { distance: number; bearing: number; name: string };
  onSelectBeacon?: () => void;
  /** An SOS is on in the crew: the rim and rings turn red. */
  alarm?: boolean;
};

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Two rings that keep growing out of the beacon spot. */
function Pulse({ x, y }: { x: number; y: number }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(t, {
        toValue: 1,
        duration: 2400,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [t]);
  return (
    <>
      {[0, 0.5].map(offset => {
        const phase = Animated.modulo(Animated.add(t, offset), 1);
        return (
          <AnimatedCircle
            key={offset}
            cx={x}
            cy={y}
            r={phase.interpolate({ inputRange: [0, 1], outputRange: [8, 34] })}
            fill="none"
            stroke={palette.pink}
            strokeWidth={2.5}
            opacity={phase.interpolate({
              inputRange: [0, 1],
              outputRange: [0.9, 0],
            })}
          />
        );
      })}
    </>
  );
}

export function Radar({
  size,
  members,
  heading,
  selected,
  onSelect,
  meet,
  onSelectMeet,
  beacon,
  onSelectBeacon,
  alarm,
}: Props) {
  const theme = useTheme();
  const rim = alarm ? palette.red : theme.ink;
  // Room for the north tab above and the hard shadow below-right.
  const center = size / 2 - SHADOW / 2;
  const disc = size / 2 - 14;
  const radius = disc - MARKER_R - 10;
  const rotation = heading ?? 0;

  const range = useMemo(() => {
    const farthest = members.reduce(
      (max, m) => Math.max(max, m.distance),
      Math.max(meet?.distance ?? 0, beacon?.distance ?? 0),
    );
    return RANGES.find(r => r >= farthest * 1.15) ?? RANGES[RANGES.length - 1];
  }, [members, meet?.distance, beacon?.distance]);

  // Square-root scale: keeps close friends from collapsing into the center.
  const toPx = (meters: number) =>
    radius * Math.sqrt(Math.min(1, Math.max(0, meters) / range));
  const at = (bearing: number, meters: number) => {
    const r = toPx(meters);
    const angle = ((bearing - rotation - 90) * Math.PI) / 180;
    return { x: center + Math.cos(angle) * r, y: center + Math.sin(angle) * r };
  };

  // A friend right next to us still gets a dot just outside our own marker
  // (r 15), so neither hides the other and it stays tappable.
  const minFriendPx = 15 + MARKER_R + 4;
  const placed = members.map(member => {
    const r = Math.max(minFriendPx, toPx(member.distance));
    const angle = ((member.bearing - rotation - 90) * Math.PI) / 180;
    const p = {
      x: center + Math.cos(angle) * r,
      y: center + Math.sin(angle) * r,
    };
    const halo = Math.min(
      radius,
      (toPx(member.distance + member.accuracy) -
        toPx(member.distance - member.accuracy)) /
        2,
    );
    return { member, ...p, halo };
  });
  const meetPos = meet ? at(meet.bearing, meet.distance) : undefined;
  const beaconPos = beacon ? at(beacon.bearing, beacon.distance) : undefined;

  // Skip the MEET label where it would sit on top of you or a friend's name.
  const meetLabelFree =
    !!meetPos &&
    Math.hypot(meetPos.x - center, meetPos.y - center) > 26 &&
    placed.every(p => Math.hypot(p.x - meetPos.x, p.y - meetPos.y) > 30);

  const northAngle = ((-rotation - 90) * Math.PI) / 180;
  const north = {
    x: center + Math.cos(northAngle) * disc,
    y: center + Math.sin(northAngle) * disc,
  };

  const inner = range / 5;
  const label = theme.faint;

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle cx={center + SHADOW} cy={center + SHADOW} r={disc} fill={rim} />
        <Circle
          cx={center}
          cy={center}
          r={disc}
          fill={theme.surface}
          stroke={rim}
          strokeWidth={alarm ? 3 : 2}
        />
        {[inner, range].map(m => (
          <Circle
            key={m}
            cx={center}
            cy={center}
            r={toPx(m)}
            stroke={alarm ? palette.red : theme.ring}
            strokeOpacity={alarm ? 0.45 : 1}
            strokeWidth={1.5}
            fill="none"
          />
        ))}
        <SvgText
          x={center + toPx(range) * 0.66}
          y={center + toPx(range) * 0.66 + 3}
          fill={label}
          fontSize={9}
          fontFamily={fonts.heavy}
          letterSpacing={0.5}
          textAnchor="middle"
        >
          {formatDistance(range).toUpperCase()}
        </SvgText>
        <SvgText
          x={center + toPx(inner) * 0.72 + 4}
          y={center - toPx(inner) * 0.72}
          fill={label}
          fontSize={9}
          fontFamily={fonts.heavy}
        >
          {formatDistance(inner).replace(' m', '').toUpperCase()}
        </SvgText>

        {/* North tab on the rim, always upright. */}
        <Rect
          x={north.x - 11}
          y={north.y - 10}
          width={22}
          height={20}
          rx={3}
          fill={palette.lime}
          stroke={theme.ink}
          strokeWidth={2}
        />
        <SvgText
          x={north.x}
          y={north.y + 4.5}
          fill={palette.ink}
          fontSize={12}
          fontFamily={fonts.display}
          textAnchor="middle"
        >
          N
        </SvgText>

        {meetPos ? (
          <G>
            <Rect
              x={meetPos.x - 7}
              y={meetPos.y - 7}
              width={14}
              height={14}
              fill={palette.lime}
              stroke={theme.ink}
              strokeWidth={2}
              transform={`rotate(45 ${meetPos.x} ${meetPos.y})`}
            />
            {meetLabelFree ? (
              <SvgText
                x={meetPos.x}
                y={meetPos.y + 23}
                fill={label}
                fontSize={9}
                fontFamily={fonts.heavy}
                letterSpacing={0.8}
                textAnchor="middle"
              >
                MEET
              </SvgText>
            ) : null}
          </G>
        ) : null}

        {beaconPos ? (
          <G>
            <Pulse x={beaconPos.x} y={beaconPos.y} />
            <Circle
              cx={beaconPos.x}
              cy={beaconPos.y}
              r={6}
              fill={palette.pink}
              stroke={theme.ink}
              strokeWidth={2}
            />
          </G>
        ) : null}

        {placed.map(({ member, x, y, halo }) => {
          const isSelected = member.address === selected;
          return (
            <G key={member.address} opacity={member.stale ? 0.42 : 1}>
              {halo > MARKER_R + 4 ? (
                <Circle
                  cx={x}
                  cy={y}
                  r={halo}
                  fill={member.color}
                  opacity={0.1}
                />
              ) : null}
              {member.sos ? (
                <Circle
                  cx={x}
                  cy={y}
                  r={MARKER_R + 6}
                  stroke={palette.red}
                  strokeWidth={3}
                  fill="none"
                />
              ) : null}
              {isSelected ? (
                <Circle
                  cx={x}
                  cy={y}
                  r={MARKER_R + 5}
                  stroke={theme.ink}
                  strokeWidth={2}
                  fill="none"
                />
              ) : null}
              <Circle
                cx={x}
                cy={y}
                r={MARKER_R}
                fill={member.color}
                stroke={theme.ink}
                strokeWidth={2}
              />
              <SvgText
                x={x}
                y={y + 4.6}
                fill={textOn(member.color)}
                fontSize={12.5}
                fontFamily={fonts.display}
                textAnchor="middle"
              >
                {member.name.slice(0, 1).toUpperCase()}
              </SvgText>
              <SvgText
                x={x}
                y={y + MARKER_R + 14}
                fill={theme.text}
                fontSize={9.5}
                fontFamily={fonts.heavy}
                letterSpacing={0.6}
                textAnchor="middle"
              >
                {member.name.toUpperCase()}
              </SvgText>
              {member.stale && member.ageLabel ? (
                <SvgText
                  x={x}
                  y={y + MARKER_R + 25}
                  fill={theme.text}
                  fontSize={8.5}
                  fontFamily={fonts.bold}
                  letterSpacing={0.6}
                  textAnchor="middle"
                >
                  {member.ageLabel}
                </SvgText>
              ) : null}
            </G>
          );
        })}

        <Circle
          cx={center}
          cy={center}
          r={15}
          fill={palette.ink}
          stroke={theme.ink}
          strokeWidth={2}
        />
        {heading !== undefined ? (
          <Path
            d={`M ${center} ${center - 8} L ${center + 6} ${
              center + 6
            } L ${center} ${center + 2.5} L ${center - 6} ${center + 6} Z`}
            fill={palette.lime}
          />
        ) : (
          <Circle cx={center} cy={center} r={5} fill={palette.lime} />
        )}
      </Svg>

      {meetPos && onSelectMeet ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Meeting point, ${formatDistance(
            meet?.distance ?? 0,
          )}`}
          onPress={onSelectMeet}
          hitSlop={8}
          style={[
            styles.hit,
            { left: meetPos.x - MARKER_R - 6, top: meetPos.y - MARKER_R - 6 },
          ]}
        />
      ) : null}
      {beaconPos && onSelectBeacon ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${beacon?.name}'s beacon, ${formatDistance(
            beacon?.distance ?? 0,
          )}`}
          onPress={onSelectBeacon}
          hitSlop={8}
          style={[
            styles.hit,
            {
              left: beaconPos.x - MARKER_R - 6,
              top: beaconPos.y - MARKER_R - 6,
            },
          ]}
        />
      ) : null}
      {placed.map(({ member, x, y }) => (
        <Pressable
          key={member.address}
          accessibilityRole="button"
          accessibilityLabel={`${member.name}, ${formatDistance(
            member.distance,
          )}`}
          onPress={() => onSelect(member.address)}
          hitSlop={8}
          style={[
            styles.hit,
            { left: x - MARKER_R - 6, top: y - MARKER_R - 6 },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  hit: {
    position: 'absolute',
    width: (MARKER_R + 6) * 2,
    height: (MARKER_R + 6) * 2,
    borderRadius: MARKER_R + 6,
  },
});
