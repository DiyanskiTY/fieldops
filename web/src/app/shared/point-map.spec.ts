import { ComponentFixture, TestBed } from '@angular/core/testing';
import { latLng } from 'leaflet';

import { PointMap } from './point-map';

describe('PointMap', () => {
  let fixture: ComponentFixture<PointMap>;

  async function open(pickable: boolean): Promise<PointMap> {
    fixture = TestBed.createComponent(PointMap);
    fixture.componentRef.setInput('label', 'Map: where the customer is');
    fixture.componentRef.setInput('pickable', pickable);
    fixture.componentRef.setInput('point', { lat: 42.4246, lng: 25.6306 });
    await fixture.whenStable();
    return fixture.componentInstance;
  }

  afterEach(() => fixture.destroy());

  const leafletMap = () => fixture.componentInstance['map']()!;

  it('sets the point where the map is clicked, when pickable', async () => {
    const pointMap = await open(true);
    leafletMap().fire('click', { latlng: latLng(42.43017654, 25.64123456) });
    expect(pointMap.point()).toEqual({ lat: 42.430177, lng: 25.641235 });
  });

  it('only shows the point otherwise', async () => {
    const pointMap = await open(false);
    leafletMap().fire('click', { latlng: latLng(42.43, 25.64) });
    expect(pointMap.point()).toEqual({ lat: 42.4246, lng: 25.6306 });
    expect(leafletMap().scrollWheelZoom.enabled()).toBe(false);
  });

  it('opens near a given place while there is no point, without a pin', async () => {
    fixture = TestBed.createComponent(PointMap);
    fixture.componentRef.setInput('label', 'Map: click where the customer is');
    fixture.componentRef.setInput('pickable', true);
    fixture.componentRef.setInput('near', { lat: 42.5, lng: 25.9 });
    await fixture.whenStable();
    expect(leafletMap().getCenter().lat).toBeCloseTo(42.5, 4);
    expect(leafletMap().getCenter().lng).toBeCloseTo(25.9, 4);
    expect(fixture.componentInstance['pin']).toBeNull();
  });

  it('brings a point that moved off the map into view', async () => {
    await open(false);
    fixture.componentRef.setInput('point', { lat: 42.5, lng: 25.9 });
    await fixture.whenStable();
    expect(leafletMap().getCenter().lat).toBeCloseTo(42.5, 4);
    expect(leafletMap().getCenter().lng).toBeCloseTo(25.9, 4);
  });
});
