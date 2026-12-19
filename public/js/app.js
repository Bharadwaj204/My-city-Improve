// client-side logic for complaint submission
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('complaintForm');
  const photoInput = document.getElementById('photo');
  const preview = document.getElementById('photoPreview');

  photoInput.addEventListener('change', () => {
    preview.innerHTML = '';
    const f = photoInput.files[0];
    if (!f) return;
    const img = document.createElement('img');
    img.className = 'preview';
    img.src = URL.createObjectURL(f);
    preview.appendChild(img);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append('description', document.getElementById('description').value);
    fd.append('email', document.getElementById('email').value);
    fd.append('lat', document.getElementById('lat').value);
    fd.append('lng', document.getElementById('lng').value);
    if (photoInput.files[0]) fd.append('photo', photoInput.files[0]);

    const res = await fetch('/api/complaints', { method: 'POST', body: fd });
    const body = await res.json();
    if (res.ok) {
      alert('Complaint submitted! Your id: ' + body.id + '\nSave this id to track status.');
      form.reset(); preview.innerHTML='';
    } else {
      alert('Error: ' + (body.error || JSON.stringify(body)));
    }
  });
});

// Enhanced map integration
let map;
let marker;
let geocoder;

function initMap() {
  const latInput = document.getElementById('lat');
  const lngInput = document.getElementById('lng');
  const mapDiv = document.getElementById('map');
  
  // Default center (Bangalore, India - you can change this)
  const center = { lat: 12.9716, lng: 77.5946 };
  
  // Initialize map
  map = new google.maps.Map(mapDiv, {
    center: center,
    zoom: 13,
    mapTypeControl: true,
    streetViewControl: true,
    fullscreenControl: true,
    zoomControl: true
  });
  
  // Initialize geocoder
  geocoder = new google.maps.Geocoder();
  
  // Add click listener to place marker
  map.addListener('click', (e) => {
    placeMarker(e.latLng);
    updateLatLngInputs(e.latLng);
  });
  
  // Add search box for address lookup
  const searchBoxDiv = document.createElement('div');
  searchBoxDiv.style.margin = '10px';
  const searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.placeholder = 'Search for a location...';
  searchInput.style.padding = '8px';
  searchInput.style.width = '250px';
  searchInput.style.border = '1px solid #ccc';
  searchInput.style.borderRadius = '4px';
  searchBoxDiv.appendChild(searchInput);
  map.controls[google.maps.ControlPosition.TOP_LEFT].push(searchBoxDiv);
  
  // Add search functionality
  searchInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      geocodeAddress(searchInput.value);
    }
  });
  
  // Add current location button
  const locationButtonDiv = document.createElement('div');
  const locationButton = document.createElement('button');
  locationButton.textContent = 'My Location';
  locationButton.style.padding = '8px';
  locationButton.style.margin = '10px';
  locationButton.style.border = '1px solid #ccc';
  locationButton.style.borderRadius = '4px';
  locationButton.style.backgroundColor = 'white';
  locationButton.style.cursor = 'pointer';
  locationButton.title = 'Get current location';
  locationButtonDiv.appendChild(locationButton);
  map.controls[google.maps.ControlPosition.TOP_RIGHT].push(locationButtonDiv);
  
  locationButton.addEventListener('click', () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const pos = {
            lat: position.coords.latitude,
            lng: position.coords.longitude
          };
          placeMarker(pos);
          map.setCenter(pos);
          updateLatLngInputs(pos);
        },
        () => {
          alert("Error: The Geolocation service failed.");
        }
      );
    } else {
      alert("Error: Your browser doesn't support geolocation.");
    }
  });
}

function placeMarker(location) {
  // Remove existing marker if any
  if (marker) {
    marker.setMap(null);
  }
  
  // Create new marker
  marker = new google.maps.Marker({
    position: location,
    map: map,
    draggable: true
  });
  
  // Add drag listener to update position
  marker.addListener('dragend', (e) => {
    updateLatLngInputs(e.latLng);
  });
}

function updateLatLngInputs(latLng) {
  document.getElementById('lat').value = latLng.lat().toFixed(6);
  document.getElementById('lng').value = latLng.lng().toFixed(6);
}

function geocodeAddress(address) {
  if (!geocoder) return;
  
  geocoder.geocode({ address: address }, (results, status) => {
    if (status === 'OK') {
      map.setCenter(results[0].geometry.location);
      placeMarker(results[0].geometry.location);
      updateLatLngInputs(results[0].geometry.location);
    } else {
      alert('Geocode was not successful for the following reason: ' + status);
    }
  });
}

// Add reverse geocoding to get address from coordinates
function reverseGeocode(latLng) {
  if (!geocoder) return;
  
  geocoder.geocode({ location: latLng }, (results, status) => {
    if (status === 'OK' && results[0]) {
      // You could display the address to the user here
      console.log('Address:', results[0].formatted_address);
    }
  });
}