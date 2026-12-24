// The video view comes from the WebRTC engine; loaded only when a call screen opens.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useRtcView(): any {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('react-native-webrtc').RTCView;
}
