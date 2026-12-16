for (const chart of document.querySelectorAll('.site-stats .spark')) {
    const points = JSON.parse(chart.dataset.points);
    const input = chart.querySelector('input');
    const output = chart.querySelector('output');
    const dots = chart.querySelectorAll('i');

    function show(index) {
        const point = points[index];
        const text = point.date + ' · ' + point.value.toLocaleString('en-US');
        chart.querySelector('.selected')?.classList.remove('selected');
        dots[index].classList.add('selected');
        input.value = index;
        input.setAttribute('aria-valuetext', text);
        output.textContent = text;
    }

    function selectDate(event) {
        const {left, width} = chart.getBoundingClientRect();
        const x = (event.clientX - left) * 100 / width;
        const index = points.findIndex((p, i) => i === points.length - 1 || x < (p.x + points[i + 1].x) / 2);
        show(index);
    }

    // Keep native keyboard steps, but map pointer positions to elapsed dates.
    input.addEventListener('input', () => show(input.valueAsNumber));
    chart.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        event.preventDefault();
        input.focus({preventScroll: true});
        chart.setPointerCapture(event.pointerId);
        selectDate(event);
    });
    chart.addEventListener('pointermove', selectDate);
    chart.addEventListener('pointerleave', () => {
        if (document.activeElement !== input) show(points.length - 1);
    });
    show(points.length - 1);
}
