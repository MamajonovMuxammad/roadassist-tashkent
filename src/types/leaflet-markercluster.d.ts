import 'leaflet';

declare module 'leaflet' {
  interface MarkerCluster {
    getChildCount(): number;
  }

  interface MarkerClusterGroupOptions {
    showCoverageOnHover?: boolean;
    maxClusterRadius?: number;
    spiderfyOnMaxZoom?: boolean;
    iconCreateFunction?: (cluster: MarkerCluster) => L.DivIcon | L.Icon;
  }

  class MarkerClusterGroup extends L.FeatureGroup {}

  function markerClusterGroup(options?: MarkerClusterGroupOptions): MarkerClusterGroup;
}
