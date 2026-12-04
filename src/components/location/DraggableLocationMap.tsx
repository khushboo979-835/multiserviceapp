import React, { useEffect, useRef } from "react";
import { StyleProp, ViewStyle } from "react-native";
import MapView, { Marker, Region } from "react-native-maps";

interface DraggableLocationMapProps {
  latitude: number;
  longitude: number;
  onCoordinateChange: (latitude: number, longitude: number) => void;
  style?: StyleProp<ViewStyle>;
}

export function isValidMapCoordinate(latitude: unknown, longitude: unknown): boolean {
  return (
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    !(latitude === 0 && longitude === 0)
  );
}

export default function DraggableLocationMap({
  latitude,
  longitude,
  onCoordinateChange,
  style,
}: DraggableLocationMapProps) {
  const mapRef = useRef<MapView>(null);
  const region: Region = {
    latitude,
    longitude,
    latitudeDelta: 0.005,
    longitudeDelta: 0.005,
  };

  useEffect(() => {
    mapRef.current?.animateToRegion(region, 250);
  }, [latitude, longitude]);

  return (
    <MapView
      ref={mapRef}
      style={style}
      initialRegion={region}
      onPress={(event) =>
        onCoordinateChange(
          event.nativeEvent.coordinate.latitude,
          event.nativeEvent.coordinate.longitude
        )
      }
    >
      <Marker
        coordinate={{ latitude, longitude }}
        draggable
        onDragEnd={(event) =>
          onCoordinateChange(
            event.nativeEvent.coordinate.latitude,
            event.nativeEvent.coordinate.longitude
          )
        }
      />
    </MapView>
  );
}
