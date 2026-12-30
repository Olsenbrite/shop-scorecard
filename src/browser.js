// The page is complete without this file. It adds the week slider, chart hover and the list filter.
const slider = document.querySelector('#week');
const names = JSON.parse(slider.dataset.names);
const charts = [...document.querySelectorAll('.trend')].map((figure) => ({
  figure,
  svg: figure.querySelector('svg'),
  points: JSON.parse(figure.dataset.points),
}));

// One week is selected at a time and every chart shows it.
function showWeek(index) {
  slider.value = index;
  slider.setAttribute('aria-valuetext', `Week starting ${names[index]}`);
  document.querySelector('#week-name').textContent = names[index];
  for (const { figure, points } of charts) {
    const { x, y, score } = points[index];
    figure.querySelector('.readout').textContent = score === null ? 'Not ranked' : score.toFixed(1);
    const cursor = figure.querySelector('.cursor');
    cursor.setAttribute('x1', x);
    cursor.setAttribute('x2', x);
    const dot = figure.querySelector('.dot');
    dot.style.display = score === null ? 'none' : '';
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y ?? 0);
  }
}

for (const { svg, points } of charts) {
  const showNearestWeek = (event) => {
    const box = svg.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * svg.viewBox.baseVal.width;
    const distances = points.map((point) => Math.abs(point.x - x));
    showWeek(distances.indexOf(Math.min(...distances)));
  };
  svg.addEventListener('pointermove', showNearestWeek);
  svg.addEventListener('pointerdown', showNearestWeek); // a tap on a phone
}
slider.addEventListener('input', () => showWeek(Number(slider.value)));
showWeek(names.length - 1);

const show = document.querySelector('#show');
function filterList() {
  const items = [...document.querySelectorAll('.quality li')];
  items.forEach((item) => { item.hidden = show.value !== '' && item.dataset.action !== show.value; });
  document.querySelector('#shown').textContent = `${items.filter((item) => !item.hidden).length} entries`;
}
show.addEventListener('change', filterList);
show.value = 'excluded'; // start with the rows a reader should worry about most
filterList();
