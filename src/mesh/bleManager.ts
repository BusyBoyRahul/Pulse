import {Platform} from 'react-native';

import {MeshEngine} from './meshEngine';
import {NearbyMeshTransport} from './transport/NearbyMeshTransport';
import {BleMeshTransport} from './transport/BleMeshTransport';
import {MultiTransport} from './transport/MultiTransport';
import {getInternetTransport} from '@/net/internet';
import type {MeshTransport} from './transport/types';
import {getIdentity} from '@/services/identity';

/**
 * Assembles the production mesh: a transport + relay engine keyed to this device's identity, as a lazily-created singleton so
 * the whole app shares one radio and one seen-cache. Android uses Nearby Connections; other platforms use the BLE transport.
 * Tests build their own MeshEngine with a LoopbackTransport instead.
 */
let engine: MeshEngine | null = null;

function defaultTransport(): MeshTransport {
  const radio = Platform.OS === 'android' ? new NearbyMeshTransport() : new BleMeshTransport();
  // Bluetooth/Wi-Fi AND the internet; the internet road is switched on/off by the "Internet" setting.
  return new MultiTransport([radio, getInternetTransport()]);
}

export function getMeshEngine(transport?: MeshTransport): MeshEngine {
  if (!engine) {
    const selfKey = getIdentity().publicKey;
    engine = new MeshEngine(transport ?? defaultTransport(), selfKey);
  }
  return engine;
}
