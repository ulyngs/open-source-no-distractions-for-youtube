// Mark the popup as running on an iPhone (or not) before it is drawn.
// A screen-width check is not enough: an iPad mini is narrower than 768
// points, and the iPhone layout (width: 100%) makes the iPad's pop-over
// keep resizing itself.
(function () {
    var isIPhone = /iPhone|iPod/.test(navigator.userAgent);
    document.documentElement.classList.add(isIPhone ? 'is-iphone' : 'not-iphone');
})();
