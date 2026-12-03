/**
 * H5P.WriteOnMap 1.0 — "Kirjuta kaardile".
 * Iseseisev sisutüüp: vastaja klõpsab kaardil kukutusalal ja kirjutab objekti
 * nime. Ei sõltu H5P.PlaceOnMap'ist.
 */
H5P.WriteOnMap = (function ($, EventDispatcher) {
  'use strict';

  var VB = 1000; // SVG viewBox width

  function labelTransform(pos) {
    var g = '0.55em';
    switch (pos) {
      case 'n':  return 'translate(-50%,-100%) translateY(-' + g + ')';
      case 's':  return 'translate(-50%,0) translateY(' + g + ')';
      case 'e':  return 'translate(0,-50%) translateX(' + g + ')';
      case 'w':  return 'translate(-100%,-50%) translateX(-' + g + ')';
      case 'ne': return 'translate(0,-100%) translate(' + g + ',-' + g + ')';
      case 'nw': return 'translate(-100%,-100%) translate(-' + g + ',-' + g + ')';
      case 'se': return 'translate(0,0) translate(' + g + ',' + g + ')';
      case 'sw': return 'translate(-100%,0) translate(-' + g + ',' + g + ')';
      default:   return 'translate(-50%,-50%)';
    }
  }

  // ---------------------------------------------------------------- helpers

  function extend(target, source) {
    for (var key in source) {
      if (!source.hasOwnProperty(key)) {
        continue;
      }
      if (typeof source[key] === 'object' && source[key] !== null &&
          !Array.isArray(source[key])) {
        if (typeof target[key] !== 'object' || target[key] === null ||
            Array.isArray(target[key])) {
          target[key] = {};
        }
        extend(target[key], source[key]);
      }
      else if (source[key] !== undefined) {
        target[key] = source[key];
      }
    }
    return target;
  }

  function decodeName(b64) {
    try {
      return decodeURIComponent(escape(atob(b64 || '')));
    }
    catch (e) {
      return b64 || '';
    }
  }

  // Object names may contain simple HTML (e.g. H<sub>2</sub>O, x<sup>2</sup>).
  // In HTML contexts we render it as-is; for SVG <text> labels we convert
  // <sub>/<sup> to Unicode and drop any remaining tags.
  var SUB_MAP = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅',
    '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '=': '₌',
    '(': '₍', ')': '₎', 'a': 'ₐ', 'e': 'ₑ', 'o': 'ₒ', 'x': 'ₓ', 'h': 'ₕ',
    'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ', 'p': 'ₚ', 's': 'ₛ', 't': 'ₜ' };
  var SUP_MAP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵',
    '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '=': '⁼',
    '(': '⁽', ')': '⁾', 'n': 'ⁿ', 'i': 'ⁱ' };
  function stripTags(s) {
    var d = document.createElement('div');
    d.innerHTML = s || '';
    return d.textContent || '';
  }
  function mapChars(s, map) {
    return String(s).replace(/[\s\S]/g, function (c) {
      return map[c] || map[c.toLowerCase()] || c;
    });
  }
  function nameToSvgText(html) {
    if (!html) {
      return '';
    }
    var s = String(html)
      .replace(/<sub>([\s\S]*?)<\/sub>/gi, function (m, inner) {
        return mapChars(stripTags(inner), SUB_MAP);
      })
      .replace(/<sup>([\s\S]*?)<\/sup>/gi, function (m, inner) {
        return mapChars(stripTags(inner), SUP_MAP);
      });
    return stripTags(s);
  }

  function parseShapes(str) {
    var shapes = [];
    (str || '').split('\n').forEach(function (line) {
      line = line.trim();
      if (!line) {
        return;
      }
      var parts = line.split('|');
      if (parts.length < 3) {
        return;
      }
      var points = parts[2].split(';').map(function (p) {
        return p.split(',').map(Number);
      }).filter(function (p) {
        return p.length === 2 && isFinite(p[0]) && isFinite(p[1]);
      });
      if (points.length === 0) {
        return;
      }
      var shape = { type: parts[0], name: decodeName(parts[1]), points: points };
      if (parts[3] !== undefined && parts[3] !== '') {
        if (/^[0-9.]+$/.test(parts[3])) {
          // Legacy format: a plain number is the point size.
          var size = parseFloat(parts[3]);
          if (isFinite(size)) {
            shape.size = Math.min(80, Math.max(4, size));
          }
        }
        else {
          // Style segment: comma-separated key:value pairs.
          parts[3].split(',').forEach(function (pair) {
            var kv = pair.split(':');
            if (kv.length !== 2) {
              return;
            }
            var v = kv[1];
            if (kv[0] === 'r' && isFinite(parseFloat(v))) {
              shape.size = Math.min(80, Math.max(4, parseFloat(v)));
            }
            else if (kv[0] === 'w' && isFinite(parseFloat(v))) {
              shape.width = Math.min(20, Math.max(0.5, parseFloat(v)));
            }
            else if (kv[0] === 'o' && isFinite(parseFloat(v))) {
              shape.opacity = Math.min(100, Math.max(0, parseFloat(v))) / 100;
            }
            else if (kv[0] === 'so' && isFinite(parseFloat(v))) {
              shape.strokeOpacity = Math.min(100, Math.max(0, parseFloat(v))) / 100;
            }
            else if (kv[0] === 'h') {
              shape.hidden = (v === '1' || v === 'true');
            }
            else if (kv[0] === 'nn') {
              shape.noName = (v === '1' || v === 'true');
            }
            else if (kv[0] === 'md') {
              shape.mandatory = !(v === '0' || v === 'false');
            }
            else if (kv[0] === 'im') {
              shape.useImage = (v === '1' || v === 'true');
            }
            else if (kv[0] === 'iu') {
              shape.imageUrl = decodeName(v);
            }
            else if (kv[0] === 'img' && isFinite(parseInt(v, 10))) {
              shape.imageIndex = parseInt(v, 10);
            }
            else if (kv[0] === 'iw' && isFinite(parseFloat(v))) {
              shape.imageWidth = parseFloat(v);
            }
            else if (kv[0] === 'ip') {
              shape.imageUnit = (v === 'x') ? 'px' : 'percent';
            }
            else if (kv[0] === 'lp') {
              shape.labelPos = v;
            }
            else if ((kv[0] === 's' || kv[0] === 'f') &&
                /^[0-9a-fA-F]{6}$/.test(v)) {
              shape[kv[0] === 's' ? 'stroke' : 'fill'] = '#' + v;
            }
          });
        }
      }
      shapes.push(shape);
    });
    return shapes;
  }

  // --- geometry, in aspect-corrected normalized space (units of image width)

  function corr(p, aspect) {
    return { x: p[0], y: p[1] * aspect };
  }

  function dist(a, b) {
    var dx = a.x - b.x;
    var dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function distToSegment(p, a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var len2 = dx * dx + dy * dy;
    if (len2 === 0) {
      return dist(p, a);
    }
    var t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
  }

  function distToPolyline(p, pts, close) {
    var min = Infinity;
    var n = pts.length;
    var last = close ? n : n - 1;
    for (var i = 0; i < last; i++) {
      var d = distToSegment(p, pts[i], pts[(i + 1) % n]);
      if (d < min) {
        min = d;
      }
    }
    return min;
  }

  function pointInPolygon(p, pts) {
    var inside = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var intersects = ((pts[i].y > p.y) !== (pts[j].y > p.y)) &&
        (p.x < (pts[j].x - pts[i].x) * (p.y - pts[i].y) /
          (pts[j].y - pts[i].y) + pts[i].x);
      if (intersects) {
        inside = !inside;
      }
    }
    return inside;
  }

  function hitShape(shape, clickPos, aspect, tolerance) {
    var p = corr(clickPos, aspect);
    var pts = shape.points.map(function (q) {
      return corr(q, aspect);
    });
    if (shape.type === 'point') {
      // Forgiveness = at least the point's own radius (author-set size).
      return dist(p, pts[0]) <= Math.max(tolerance, (shape.size || 12) / 1000);
    }
    if (shape.type === 'line') {
      // Forgiveness corridor half-width = at least half the author-set width.
      var lineHalf = (shape.width || 3) / 200;
      return distToPolyline(p, pts, false) <= Math.max(tolerance, lineHalf);
    }
    return pointInPolygon(p, pts) ||
      distToPolyline(p, pts, true) <= tolerance / 2;
  }

  function centroid(points) {
    var x = 0;
    var y = 0;
    points.forEach(function (p) {
      x += p[0];
      y += p[1];
    });
    return [x / points.length, y / points.length];
  }

  function svgEl(tag, attrs) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var k in attrs) {
      el.setAttribute(k, attrs[k]);
    }
    return el;
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var XHTML_NS = 'http://www.w3.org/1999/xhtml';

  // A map label as an HTML element inside a <foreignObject>, so the name can
  // contain HTML and LaTeX (\(x^3\)) and be rendered by H5P.MathDisplay/MathJax
  // exactly like instructions are. Positioned in viewBox units.
  function htmlLabelEl(cx, cy, name, cls, above) {
    var W = 460, H = 60;
    var fo = document.createElementNS(SVG_NS, 'foreignObject');
    fo.setAttribute('x', cx - W / 2);
    fo.setAttribute('y', (above ? cy - 14 : cy) - H / 2);
    fo.setAttribute('width', W);
    fo.setAttribute('height', H);
    fo.setAttribute('class', cls + '-wrap');
    fo.style.overflow = 'visible';
    fo.style.pointerEvents = 'none';
    var div = document.createElementNS(XHTML_NS, 'div');
    div.setAttribute('class', cls);
    div.innerHTML = name || '';
    fo.appendChild(div);
    return fo;
  }

  /** Apply the author's custom style to a rendered SVG element. */
  function applyStyle(el, shape) {
    if (!shape) {
      return;
    }
    var css = '';
    if (shape.stroke) {
      css += 'stroke:' + shape.stroke + ';';
    }
    if (shape.strokeOpacity !== undefined) {
      css += 'stroke-opacity:' + shape.strokeOpacity + ';';
    }
    if (shape.width && shape.type === 'line') {
      css += 'stroke-width:' + shape.width + ';';
    }
    if (shape.type !== 'line') {
      if (shape.fill) {
        css += 'fill:' + shape.fill + ';';
      }
      if (shape.opacity !== undefined) {
        css += 'fill-opacity:' + shape.opacity + ';';
      }
      else if (shape.type === 'polygon' && shape.fill) {
        css += 'fill-opacity:0.3;';
      }
    }
    if (css) {
      el.setAttribute('style', css);
    }
  }

  // ------------------------------------------------------------ constructor

  // -------------------------------------------------------- shared utilities

  function normText(s) {
    var d = document.createElement('div');
    d.innerHTML = s || '';
    var txt = d.textContent || d.innerText || '';
    return txt.replace(/\s+/g, ' ').trim();
  }

  function splitLines(s) {
    return String(s || '').split(/\r?\n/).map(function (l) {
      return l.trim();
    }).filter(function (l) { return l.length; });
  }

  // Resolve an image reference: full URLs pass through; a relative path is an
  // uploaded H5P file resolved against the content.
  function resolveImage(url, contentId) {
    if (!url) { return ''; }
    if (/^(https?:|data:|blob:|\/\/)/.test(url)) { return url; }
    try { return H5P.getPath(url, contentId); }
    catch (e) { return url; }
  }

  // Resolve a shape's image source from an uploaded file (by index into the
  // task's objectImages) or a URL.
  function shapeImageSrc(s, objImages, contentId) {
    if (!s.useImage) { return ''; }
    if (s.imageIndex != null && objImages && objImages[s.imageIndex] &&
        objImages[s.imageIndex].path) {
      return resolveImage(objImages[s.imageIndex].path, contentId);
    }
    if (s.imageUrl) { return resolveImage(s.imageUrl, contentId); }
    return '';
  }

  // A shape is answerable if it has a name or (in image modes) an image.
  function answerable(s) {
    return (s.name && !s.noName) || (s.useImage && s.imgSrc);
  }

  // Polygon area (shoelace), absolute value.
  function polygonArea(pts) {
    var s = 0;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      s += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
    }
    return Math.abs(s / 2);
  }

  // Interior point of a polygon that is farthest from its edges (grid search
  // over the bounding box, then a finer search around the best cell).
  // Coordinates in aspect-corrected space; returns [x, y] in image fractions.
  function interiorPoint(points, aspect) {
    var poly = points.map(function (q) { return corr(q, aspect); });
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    poly.forEach(function (q) {
      minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
      minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y);
    });
    var best = null, bestD = -1;
    function probe(x, y) {
      var p = { x: x, y: y };
      if (!pointInPolygon(p, poly)) { return; }
      var d = distToPolyline(p, poly, true);
      if (d > bestD) { bestD = d; best = p; }
    }
    var n = 48;
    var step = Math.max(maxX - minX, maxY - minY) / n;
    if (!(step > 0)) { return null; }
    for (var x = minX + step / 2; x < maxX; x += step) {
      for (var y = minY + step / 2; y < maxY; y += step) { probe(x, y); }
    }
    if (!best) { return null; }
    var cx = best.x, cy = best.y, fine = step / 8;
    for (var i = -8; i <= 8; i++) {
      for (var j = -8; j <= 8; j++) { probe(cx + i * fine, cy + j * fine); }
    }
    return [best.x, best.y / aspect];
  }

  // Anchor position for a placed label / marker. For a line this is the middle
  // vertex (an actual point on the line), not the centroid of its extent.
  // For a polygon: the centroid of its vertices if it lies inside the polygon;
  // otherwise (e.g. a horseshoe-shaped polygon whose centroid falls into the
  // object it surrounds) the interior point farthest from its edges.
  function markerPos(shape, aspect) {
    var pts = shape.points || [];
    if (!pts.length) { return [0.5, 0.5]; }
    if (shape.type === 'line') { return pts[Math.floor(pts.length / 2)]; }
    if (shape.type === 'point') { return pts[0]; }
    var c = centroid(pts);
    if (pts.length < 3) { return c; }
    var a = aspect || 1;
    if (shape._anchor && shape._anchor.a === a) { return shape._anchor.p; }
    var poly = pts.map(function (q) { return corr(q, a); });
    var res = pointInPolygon(corr(c, a), poly) ? c : (interiorPoint(pts, a) || c);
    shape._anchor = { a: a, p: res };
    return res;
  }

  // ---------------------------------------------------------------- content

  function WriteOnMap(params, contentId, extras) {
    var self = this;
    EventDispatcher.call(self);

    self.contentId = contentId;
    self.extras = extras || {};

    self.params = extend({
      taskDescription: '',
      tasks: [],
      behaviour: {
        navigation: 'free',
        mode: 'drag',
        tolerance: 4,
        labelsPosition: 'below',
        partsAsOne: false,
        allowMandatory: false,
        enableRetry: true,
        enableSolutionsButton: true,
        solutionShows: 'both'
      },
      l10n: {
        taskLabel: 'Ülesanne @num',
        check: 'Kontrolli',
        retry: 'Proovi uuesti',
        showSolution: 'Õige lahendus',
        viewAnswer: 'Minu vastus',
        result: 'Said @score punkti @total-st.',
        trayHelp: 'Lohista sildid kaardil õigetesse kohtadesse.',
        inputHelp: 'Klõpsa kaardil kukutusalal ja kirjuta nimi.',
        connectHelp: 'Lohista igalt sildilt, et paigutada selle marker kaardile.',
        clear: 'Tühjenda',
        noObjects: 'Ühtegi ülesannet pole määratud.'
      }
    }, params || {});

    // WriteOnMap is a standalone content type with a single mode: the learner
    // clicks a drop zone on the map and types the object's name.
    self.mode = 'input';
    self.allowMandatory = self.params.behaviour.allowMandatory === true;

    self.tasks = (Array.isArray(self.params.tasks) ? self.params.tasks : [])
      .map(function (t) {
        t = t || {};
        var type = t.objectType || 'point';
        var shapes = parseShapes(t.objects).filter(function (s) {
          return s.type === type && !s.hidden;
        });
        var objImages = Array.isArray(t.objectImages) ? t.objectImages : [];
        shapes.forEach(function (s) {
          s.imgSrc = shapeImageSrc(s, objImages, self.contentId);
        });
        // Draggable labels (drag mode): every named object + the author's extra
        // distractor texts (one per line in a single field).
        var draggables = [];
        shapes.forEach(function (s, i) {
          if (s.useImage && s.imgSrc) {
            draggables.push({ id: 'o' + i, image: s.imgSrc,
              imageWidth: s.imageWidth, imageUnit: s.imageUnit, obj: i });
          }
          else if (s.name && !s.noName) {
            draggables.push({ id: 'o' + i, text: s.name, obj: i });
          }
        });
        splitLines(t.extraOptions).forEach(function (txt, n) {
          draggables.push({ id: 'x' + n, text: txt, obj: -1 });
        });
        // Distractor images (not tied to any object): drag / connect only.
        if (self.mode === 'drag' || self.mode === 'connect') {
          (Array.isArray(t.extraImages) ? t.extraImages : []).forEach(
            function (item, n) {
              var src = '';
              if (item.image && item.image.path) {
                src = resolveImage(item.image.path, self.contentId);
              }
              else if (item.url) {
                src = resolveImage(item.url, self.contentId);
              }
              if (src) {
                draggables.push({ id: 'xi' + n, image: src,
                  imageWidth: item.width, imageUnit: item.unit, obj: -1 });
              }
            });
        }
        return {
          instruction: t.instruction || '',
          appendObjectList: !!t.appendObjectList,
          type: type,
          singleObject: !!(self.params.behaviour.partsAsOne && t.singleObject),
          showDropZones: t.showDropZones === true,
          shapes: shapes,
          draggables: draggables
        };
      })
      .filter(function (t) {
        return t.shapes.length > 0;
      });

    self.totalObjects = self.tasks.reduce(function (sum, t) {
      return sum + t.shapes.filter(answerable).length;
    }, 0);

    self.aspect = 0.75;
    self.initState();

    self.trayOrder = self.tasks.map(function (t) {
      var ids = t.draggables.map(function (d) { return d.id; });
      for (var i = ids.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = ids[i]; ids[i] = ids[j]; ids[j] = tmp;
      }
      return ids;
    });

    var prev = self.extras.previousState;
    if (prev && Array.isArray(prev.placements) &&
        prev.placements.length === self.tasks.length) {
      self.placements = prev.placements.map(function (p) {
        return Array.isArray(p) ? p.slice() : [];
      });
      self.checkedTasks = Array.isArray(prev.checkedTasks) ? prev.checkedTasks.slice() : self.tasks.map(function () { return false; });
      self.current = (prev.current !== undefined) ? prev.current : self.current;
    }
  }

  WriteOnMap.prototype = Object.create(EventDispatcher.prototype);
  WriteOnMap.prototype.constructor = WriteOnMap;

  WriteOnMap.prototype.initState = function () {
    var self = this;
    // placements[ti] = list of placed answers:
    //   { id, text, obj, pos }  (obj>=0 = bound to that zone; -1 = free position)
    self.placements = self.tasks.map(function () { return []; });
    self.checkedTasks = self.tasks.map(function () { return false; });
    self.current = 0;
    self.solutionsShown = false;
  };

  // --- Per-task checking helpers ------------------------------------------
  WriteOnMap.prototype.perTask = function () {
    return this.params.behaviour.checkMode === 'perTask';
  };
  WriteOnMap.prototype.taskChecked = function (ti) {
    return !!(this.checkedTasks && this.checkedTasks[ti]);
  };
  WriteOnMap.prototype.anyChecked = function () {
    return (this.checkedTasks || []).some(Boolean);
  };
  WriteOnMap.prototype.allChecked = function () {
    var self = this;
    return self.tasks.length > 0 && self.tasks.every(function (t, i) {
      return self.taskChecked(i);
    });
  };
  WriteOnMap.prototype.taskAnswered = function (ti) {
    return (this.placements[ti] || []).length > 0;
  };
  // When may the "Check" button be shown/pressed?
  WriteOnMap.prototype.canCheckNow = function () {
    var self = this;
    if (self.perTask()) {
      return self.current >= 0 && self.taskAnswered(self.current);
    }
    return self.tasks.length > 0 && self.tasks.every(function (t, i) {
      return self.taskAnswered(i);
    });
  };

  // Zones are visible (and clickable) when the author enabled them, or always
  // in input mode (you must see a zone to click and type into it).
  WriteOnMap.prototype.zonesVisible = function (ti) {
    return this.mode === 'input' || this.tasks[ti].showDropZones === true;
  };

  WriteOnMap.prototype.draggableById = function (ti, id) {
    var list = this.tasks[ti].draggables;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) { return list[i]; }
    }
    return null;
  };

  WriteOnMap.prototype.fillDraggable = function (el, d) {
    el.innerHTML = '';
    if (d && d.image) {
      var img = document.createElement('img');
      img.src = d.image;
      img.alt = '';
      img.className = 'wom-drag-img';
      if (d.imageWidth) {
        img.setAttribute('data-iw', d.imageWidth);
        img.setAttribute('data-iu', d.imageUnit || 'percent');
        if (d.imageUnit === 'px') {
          img.style.width = d.imageWidth + 'px';
          img.style.maxWidth = 'none';
          img.style.maxHeight = 'none';
        }
      }
      el.appendChild(img);
    }
    else {
      el.innerHTML = (d && d.text) || '';
    }
  };

  // Size percent-width tray images against the current map width (so the
  // answerer sees them at the same size they'll take on the map).
  WriteOnMap.prototype.applyImageSizes = function () {
    var self = this;
    if (!self.svg || !self.trayEl) { return; }
    var mapW = self.svg.getBoundingClientRect().width;
    if (!mapW) { return; }
    var imgs = self.trayEl.querySelectorAll('.wom-drag-img');
    Array.prototype.forEach.call(imgs, function (img) {
      var iw = parseFloat(img.getAttribute('data-iw'));
      var iu = img.getAttribute('data-iu');
      if (iw && iu !== 'px') {
        img.style.width = ((iw / 100) * mapW) + 'px';
        img.style.maxWidth = 'none';
        img.style.maxHeight = 'none';
      }
    });
  };

  WriteOnMap.prototype.itemForObj = function (ti, oi) {
    var pl = this.placements[ti];
    for (var i = 0; i < pl.length; i++) {
      if (pl[i].obj === oi) { return pl[i]; }
    }
    return null;
  };

  // ----------------------------------------------------------------- attach

  WriteOnMap.prototype.attach = function ($container) {
    var self = this;
    self.$container = $container;
    $container.addClass('h5p-writeonmap');
    $container.html('');

    var root = document.createElement('div');
    root.className = 'wom-root';
    $container[0].appendChild(root);
    self.root = root;

    if (self.params.taskDescription) {
      var desc = document.createElement('div');
      desc.className = 'wom-description';
      desc.innerHTML = self.params.taskDescription;
      root.appendChild(desc);
    }

    if (self.tasks.length === 0 || !self.params.background ||
        !self.params.background.path) {
      var msg = document.createElement('div');
      msg.className = 'wom-empty';
      msg.textContent = self.params.l10n.noObjects;
      root.appendChild(msg);
      return;
    }

    self.chipsEl = document.createElement('div');
    self.chipsEl.className = 'wom-chips';
    self.tabsEl = document.createElement('div');
    self.tabsEl.className = 'wom-tabs';
    self.chipsEl.appendChild(self.tabsEl);
    root.appendChild(self.chipsEl);

    self.promptEl = document.createElement('div');
    self.promptEl.className = 'wom-prompt';
    self.promptEl.setAttribute('aria-live', 'polite');
    self.promptText = document.createElement('div');
    self.promptText.className = 'wom-prompt-text';
    self.promptEl.appendChild(self.promptText);
    self.resultEl = document.createElement('div');
    self.resultEl.className = 'wom-result';
    self.promptEl.appendChild(self.resultEl);
    self.endActionsEl = document.createElement('div');
    self.endActionsEl.className = 'wom-end-actions';
    self.promptEl.appendChild(self.endActionsEl);
    root.appendChild(self.promptEl);

    self.trayEl = document.createElement('div');
    self.trayEl.className = 'wom-tray';

    var wrap = document.createElement('div');
    wrap.className = 'wom-map';
    self.mapWrap = wrap;
    var inner = document.createElement('div');
    inner.className = 'wom-map-inner';
    wrap.appendChild(inner);
    self.mapInner = inner;

    var above = self.params.behaviour.labelsPosition === 'above';
    if (above) {
      root.appendChild(self.trayEl);
      root.appendChild(wrap);
    }
    else {
      root.appendChild(wrap);
      root.appendChild(self.trayEl);
    }
    self.applyImageDisplay();

    // Overlay for connect-mode lines (spans the whole content: tray + map).
    self.connectLayer = svgEl('svg', { 'class': 'wom-connect-layer' });
    root.appendChild(self.connectLayer);
    if (!self._resizeHooked) {
      self._resizeHooked = true;
      window.addEventListener('resize', function () {
        self.applyImageSizes();
        self.updateConnections();
      });
    }

    var img = document.createElement('img');
    img.className = 'wom-image';
    img.alt = '';
    img.src = H5P.getPath(self.params.background.path, self.contentId);
    inner.appendChild(img);

    var buildOverlay = function () {
      self.svg = svgEl('svg', {
        'class': 'wom-svg',
        viewBox: '0 0 ' + VB + ' ' + Math.round(VB * self.aspect),
        preserveAspectRatio: 'none'
      });
      inner.appendChild(self.svg);
      self.labelLayer = document.createElement('div');
      self.labelLayer.className = 'wom-label-layer';
      inner.appendChild(self.labelLayer);
      // Map clicks: input mode → open the input popup for the clicked zone;
      // drag mode with hidden zones → nothing (placement is by dragging).
      self.svg.addEventListener('click', function (evt) {
        self.onMapClick(evt);
      });
      self.refresh();
      self.trigger('resize');
    };

    self.checkBtn = self.makeButton(self.params.l10n.check, 'primary',
      function () {
        self.check();
      });
    self.solutionBtn = self.makeButton(self.params.l10n.showSolution, 'primary',
      function () {
        self.showSolutions();
      });
    self.retryBtn = self.makeButton(self.params.l10n.retry, 'primary',
      function () {
        self.resetTask();
      });
    self.viewAnswerBtn = self.makeButton(self.params.l10n.viewAnswer, 'primary',
      function () {
        self.solutionsShown = false;
        self.refresh();
      });
    // Check button sits next to the tabs (like DrawOnMap).
    self.taskActionsEl = document.createElement('div');
    self.taskActionsEl.className = 'wom-task-actions';
    self.taskActionsEl.appendChild(self.checkBtn);
    self.chipsEl.appendChild(self.taskActionsEl);
    self.endActionsEl.appendChild(self.solutionBtn);
    self.endActionsEl.appendChild(self.viewAnswerBtn);
    self.endActionsEl.appendChild(self.retryBtn);

    if (self.params.background.width && self.params.background.height) {
      self.aspect = self.params.background.height / self.params.background.width;
      img.setAttribute('width', self.params.background.width);
      img.setAttribute('height', self.params.background.height);
      buildOverlay();
    }
    else {
      img.addEventListener('load', function () {
        self.aspect = img.naturalHeight / img.naturalWidth;
        buildOverlay();
      });
    }
    img.addEventListener('load', function () { self.trigger('resize'); });
  };

  WriteOnMap.prototype.makeButton = function (label, kind, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'wom-button wom-button-' + (kind || 'primary');
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  };

  WriteOnMap.prototype.applyImageDisplay = function () {
    var self = this;
    var wrap = self.mapWrap;
    if (!wrap) { return; }
    var d = self.params.imageDisplay || {};
    wrap.style.width = '';
    wrap.style.maxWidth = '';
    wrap.style.margin = '';
    if (d.widthMode === 'percent') {
      wrap.style.width = Math.min(100, Math.max(10, d.widthPercent || 60)) + '%';
      wrap.style.margin = '0 auto';
    }
    else if (d.widthMode === 'pixels') {
      wrap.style.width = Math.max(100, d.widthPixels || 800) + 'px';
      wrap.style.maxWidth = '100%';
      wrap.style.margin = '0 auto';
    }
    wrap.style.maxHeight = '';
    wrap.style.overflowY = '';
    if (d.verticalScroll) {
      wrap.style.maxHeight = Math.max(100, d.scrollHeight || 500) + 'px';
      wrap.style.overflowY = 'auto';
    }
  };

  WriteOnMap.prototype.toVB = function (p) {
    return [p[0] * VB, p[1] * VB * this.aspect];
  };

  WriteOnMap.prototype.renderInstruction = function (el, task) {
    el.innerHTML = task.instruction || '';
    if (task.appendObjectList) {
      var names = task.shapes.map(function (s) { return s.name; })
        .filter(function (n) { return n; }).join(', ');
      if (names) {
        var target = el.lastElementChild || el;
        var span = document.createElement('span');
        span.className = 'wom-objlist';
        span.innerHTML = names;
        target.appendChild(span);
      }
    }
  };

  WriteOnMap.prototype.drawShape = function (shape, cls) {
    var self = this;
    var pts = shape.points.map(function (p) { return self.toVB(p); });
    var el;
    if (shape.type === 'point') {
      el = svgEl('circle', {
        cx: pts[0][0], cy: pts[0][1], r: shape.size || 12,
        'class': 'wom-shape ' + cls, 'vector-effect': 'non-scaling-stroke'
      });
    }
    else {
      var str = pts.map(function (p) { return p[0] + ',' + p[1]; }).join(' ');
      el = svgEl(shape.type === 'polygon' ? 'polygon' : 'polyline', {
        points: str, 'class': 'wom-shape ' + cls,
        'vector-effect': 'non-scaling-stroke'
      });
    }
    applyStyle(el, shape);
    self.svg.appendChild(el);
    return el;
  };

  // --------------------------------------------------------------- placement

  WriteOnMap.prototype.removeById = function (ti, id) {
    if (id === null || id === undefined) { return; }
    this.placements[ti] = this.placements[ti].filter(function (it) {
      return it.id !== id;
    });
  };

  WriteOnMap.prototype.clearZone = function (ti, oi) {
    this.placements[ti] = this.placements[ti].filter(function (it) {
      return it.obj !== oi;
    });
  };

  // Place onto a specific zone (drag+visible zones, or input mode).
  WriteOnMap.prototype.placeInZone = function (ti, oi, item) {
    var self = this;
    self.removeById(ti, item.id);
    self.clearZone(ti, oi);
    var c = markerPos(self.tasks[ti].shapes[oi], self.aspect);
    self.placements[ti].push({
      id: item.id || null, text: item.text, obj: oi, pos: c
    });
  };

  // Place at a free position anywhere on the map (drag + hidden zones).
  WriteOnMap.prototype.placeFree = function (ti, item, pos) {
    var self = this;
    self.removeById(ti, item.id);
    self.placements[ti].push({
      id: item.id || null, text: item.text, obj: -1, pos: pos
    });
  };

  // --------------------------------------------------------------- drag/drop

  WriteOnMap.prototype.startDrag = function (e, source) {
    // source: { id, text } from tray, or an existing placed item to move.
    var self = this;
    if (self.taskChecked(self.current) ||
        (self.mode !== 'drag' && self.mode !== 'connect')) { return; }
    e.preventDefault();
    self.dragSource = source;
    self.dragSource = source;
    // Hide the dragged placed label during the gesture (do NOT rebuild the DOM
    // mid-gesture — removing the pressed element cancels the pointer sequence).
    if (source.el) {
      source.el.style.visibility = 'hidden';
    }
    var ghost = document.createElement('div');
    ghost.className = 'wom-drag-ghost';
    self.fillDraggable(ghost, source);
    // Append inside the .h5p-writeonmap container so the descendant CSS
    // (.h5p-writeonmap .wom-drag-ghost { position: fixed; ... }) actually
    // applies. On document.body the rule never matched, leaving an unstyled,
    // statically-positioned node that dropped into the host page layout
    // (e.g. Moodle's left region) showing the raw object name.
    (self.$container && self.$container[0] || document.body).appendChild(ghost);
    self.dragGhost = ghost;

    var move = function (ev) { self.onDragMove(ev); };
    var end = function (ev) {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', end);
      document.removeEventListener('pointercancel', end);
      self.onDrop(ev);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
    self.onDragMove(e);
  };

  WriteOnMap.prototype.onDragMove = function (e) {
    if (!this.dragGhost) { return; }
    this.dragGhost.style.left = e.clientX + 'px';
    this.dragGhost.style.top = e.clientY + 'px';
  };

  WriteOnMap.prototype.onDrop = function (e) {
    var self = this;
    if (self.dragGhost && self.dragGhost.parentNode) {
      self.dragGhost.parentNode.removeChild(self.dragGhost);
    }
    self.dragGhost = null;
    var src = self.dragSource;
    self.dragSource = null;
    if (!src) { return; }

    var ti = self.current;
    // Remove the source from its old spot now (on drop, not at drag start).
    if (src.placed && src.item) {
      self.placements[ti] = self.placements[ti].filter(function (it) {
        return it !== src.item;
      });
    }
    else if (src.id) {
      self.removeById(ti, src.id);
    }

    var overMap = false, pos = null;
    if (self.svg) {
      var rect = self.svg.getBoundingClientRect();
      var nx = (e.clientX - rect.left) / rect.width;
      var ny = (e.clientY - rect.top) / rect.height;
      if (nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1) {
        overMap = true; pos = [nx, ny];
      }
    }

    if (overMap) {
      if (self.zonesVisible(ti)) {
        var target = self.findDropTarget(ti, pos);
        if (target >= 0) {
          self.placeInZone(ti, target, { id: src.id, text: src.text });
        }
      }
      else {
        // Hidden zones: free placement anywhere on the image.
        self.placeFree(ti, { id: src.id, text: src.text }, pos);
      }
    }
    // Dropped off the map → returns to the tray (already detached).
    self.refresh();
    self.triggerXAPI('interacted');
  };

  // Object for a drop (or for a click in input mode) at pos:
  // 1) an object the position is actually on - a point or line within its own
  //    hit area (these lie on top), else the smallest polygon containing the
  //    position (so a polygon enclosed by another one can always be targeted);
  // 2) else the polygon whose edge is nearest, within the tolerance band;
  // object order in the list does not matter.
  WriteOnMap.prototype.findDropTarget = function (ti, pos) {
    var self = this;
    var shapes = self.tasks[ti].shapes;
    var tol = self.params.behaviour.tolerance / 100;
    var p = corr(pos, self.aspect);
    var onLine = -1, onLineD = Infinity;
    var inPoly = -1, inPolyA = Infinity;
    var nearEdge = -1, nearEdgeD = Infinity;
    for (var i = 0; i < shapes.length; i++) {
      var s = shapes[i];
      if (!s.points || !s.points.length) { continue; }
      var pts = s.points.map(function (q) { return corr(q, self.aspect); });
      if (s.type === 'point' || s.type === 'line') {
        if (hitShape(s, pos, self.aspect, tol)) {
          var dl = (s.type === 'point') ? dist(p, pts[0]) : distToPolyline(p, pts, false);
          if (dl < onLineD) { onLineD = dl; onLine = i; }
        }
      }
      else if (pointInPolygon(p, pts)) {
        var ar = polygonArea(pts);
        if (ar < inPolyA) { inPolyA = ar; inPoly = i; }
      }
      else {
        var de = distToPolyline(p, pts, true);
        if (de <= tol / 2 && de < nearEdgeD) { nearEdgeD = de; nearEdge = i; }
      }
    }
    if (onLine >= 0) { return onLine; }
    if (inPoly >= 0) { return inPoly; }
    if (nearEdge >= 0) { return nearEdge; }
    var best = -1, bestD = 0.12;
    for (var j = 0; j < shapes.length; j++) {
      var c = centroid(shapes[j].points);
      var d = dist([pos[0], pos[1] * self.aspect], [c[0], c[1] * self.aspect]);
      if (d < bestD) { bestD = d; best = j; }
    }
    return best;
  };

  // ---------------------------------------------------------- input mode UI

  WriteOnMap.prototype.onMapClick = function (evt) {
    var self = this;
    if (self.mode !== 'input' || self.taskChecked(self.current)) { return; }
    var rect = self.svg.getBoundingClientRect();
    var pos = [
      (evt.clientX - rect.left) / rect.width,
      (evt.clientY - rect.top) / rect.height
    ];
    var oi = self.findDropTarget(self.current, pos);
    if (oi >= 0) {
      self.openInput(oi);
    }
  };

  WriteOnMap.prototype.openInput = function (oi) {
    var self = this;
    var ti = self.current;
    self.commitInput();
    var existing = self.itemForObj(ti, oi);
    var c = markerPos(self.tasks[ti].shapes[oi], self.aspect);

    var box = document.createElement('div');
    box.className = 'wom-input-box';
    box.style.left = (c[0] * 100) + '%';
    box.style.top = (c[1] * 100) + '%';
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'wom-input';
    input.value = existing ? existing.text : '';
    box.appendChild(input);

    self.inputBox = { el: box, oi: oi, input: input };
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); self.commitInput(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); self.cancelInput(); }
    });
    input.addEventListener('blur', function () { self.commitInput(); });

    self.labelLayer.appendChild(box);
    input.focus();
    input.select();
  };

  // Commit the open input box (place / clear), then rebuild. inputBox is
  // cleared first so the blur fired by removing the focused field is a no-op.
  WriteOnMap.prototype.commitInput = function () {
    var self = this;
    if (!self.inputBox) { return; }
    var b = self.inputBox;
    self.inputBox = null;
    var v = b.input.value.trim();
    if (v) {
      self.placeInZone(self.current, b.oi, { id: null, text: v });
    }
    else {
      self.clearZone(self.current, b.oi);
    }
    if (b.el.parentNode) { b.el.parentNode.removeChild(b.el); }
    self.refresh();
    self.triggerXAPI('interacted');
  };

  WriteOnMap.prototype.cancelInput = function () {
    var self = this;
    if (!self.inputBox) { return; }
    var b = self.inputBox;
    self.inputBox = null;
    if (b.el.parentNode) { b.el.parentNode.removeChild(b.el); }
  };

  // Remove the open box without committing (used before a full rebuild).
  WriteOnMap.prototype.closeInput = function () {
    var self = this;
    if (!self.inputBox) { return; }
    var b = self.inputBox;
    self.inputBox = null;
    if (b.el.parentNode) { b.el.parentNode.removeChild(b.el); }
  };

  // ---------------------------------------------------------- tray / refresh

  WriteOnMap.prototype.placedIds = function (ti) {
    return this.placements[ti].map(function (it) { return it.id; })
      .filter(function (id) { return id; });
  };

  WriteOnMap.prototype.renderTray = function () {
    var self = this;
    if (!self.trayEl) { return; }
    self.trayEl.innerHTML = '';
    self.trayLabelEls = {};
    var answering = !self.taskChecked(self.current);
    var ti = self.current;

    // Input mode: no tray at all (the whole answer is on the map).
    if (self.mode === 'input') {
      self.trayEl.style.display = 'none';
      return;
    }

    // Connect mode: every label stays in the tray (a line links it to its
    // marker on the map). Labels remain visible after checking so the coloured
    // connection lines make sense.
    if (self.mode === 'connect') {
      if (ti < 0) { self.trayEl.style.display = 'none'; return; }
      self.trayEl.style.display = '';
      var crow = document.createElement('div');
      crow.className = 'wom-tray-row';
      self.trayEl.appendChild(crow);
      var placedC = self.placedIds(ti);
      self.trayOrder[ti].forEach(function (id) {
        var d = self.draggableById(ti, id);
        var chip = document.createElement('div');
        chip.className = 'wom-drag wom-connect-label' +
          (placedC.indexOf(id) >= 0 ? ' wom-connected' : '');
        // After checking: colour the tray label/image like the map boxes.
        if (!answering) {
          var pItem = null;
          (self.placements[ti] || []).forEach(function (it) {
            if (it.id === id) { pItem = it; }
          });
          if (pItem) {
            chip.className += self.isItemCorrect(ti, pItem)
              ? ' wom-placed-correct' : ' wom-placed-wrong';
          }
        }
        self.fillDraggable(chip, d);
        if (answering) {
          chip.addEventListener('pointerdown', function (e) {
            self.startDrag(e, { id: id, text: d.text, image: d.image });
          });
        }
        crow.appendChild(chip);
        self.trayLabelEls[id] = chip;
      });
      return;
    }

    // Drag mode: only the not-yet-placed labels; hidden after checking.
    if (!answering || ti < 0) {
      self.trayEl.style.display = 'none';
      return;
    }
    self.trayEl.style.display = '';
    var placed = self.placedIds(ti);
    var row = document.createElement('div');
    row.className = 'wom-tray-row';
    self.trayEl.appendChild(row);

    self.trayOrder[ti].forEach(function (id) {
      if (placed.indexOf(id) >= 0) { return; }
      var d = self.draggableById(ti, id);
      var chip = document.createElement('div');
      chip.className = 'wom-drag';
      self.fillDraggable(chip, d);
      chip.addEventListener('pointerdown', function (e) {
        self.startDrag(e, { id: id, text: d.text, image: d.image });
      });
      row.appendChild(chip);
    });
  };

  WriteOnMap.prototype.addPlaced = function (ti, item) {
    var self = this;
    if (!self.labelLayer) { return; }
    var zoneShape = (item.obj >= 0) ? self.tasks[ti].shapes[item.obj] : null;
    var ipos = zoneShape ? markerPos(zoneShape, self.aspect) : item.pos;
    var answering = !self.taskChecked(ti);

    // Connect mode: a circular marker on the map (the label stays in the tray;
    // a line drawn in updateConnections links them).
    if (self.mode === 'connect') {
      var mk = document.createElement('div');
      var mst = '';
      if (self.taskChecked(ti)) {
        mst = self.isItemCorrect(ti, item) ? ' wom-marker-correct'
          : ' wom-marker-wrong';
      }
      mk.className = 'wom-marker' + mst;
      mk.style.left = (ipos[0] * 100) + '%';
      mk.style.top = (ipos[1] * 100) + '%';
      if (answering) {
        mk.addEventListener('dblclick', function (e) {
          e.preventDefault();
          e.stopPropagation();
          self.placements[ti] = self.placements[ti].filter(function (it) {
            return it !== item;
          });
          self.refresh();
          self.triggerXAPI('interacted');
        });
        mk.addEventListener('pointerdown', function (e) {
          self.startDrag(e, { id: item.id, text: item.text,
            placed: true, item: item, el: mk });
        });
      }
      self.markerEls[item.id] = mk;
      self.labelLayer.appendChild(mk);
      return;
    }

    var div = document.createElement('div');
    var state = '';
    if (self.taskChecked(ti)) {
      state = self.isItemCorrect(ti, item) ? ' wom-placed-correct'
        : ' wom-placed-wrong';
    }
    var home = (item.obj >= 0) ? item.obj
      : ((item.id && item.id.charAt(0) === 'o')
        ? parseInt(item.id.slice(1), 10) : -1);
    var lshape = (home >= 0) ? self.tasks[ti].shapes[home] : null;
    var boxed = self.params.behaviour.labelStyle !== 'halo';
    var pd = item.id ? self.draggableById(ti, item.id) : null;
    if (pd && pd.image) {
      var ib = self.params.behaviour.labelStyle !== 'halo';
      div.className = 'wom-placed wom-placed-img' +
        (ib ? ' wom-img-box' : ' wom-img-halo') + state;
      div.style.left = (ipos[0] * 100) + '%';
      div.style.top = (ipos[1] * 100) + '%';
      div.style.transform = labelTransform(lshape && lshape.labelPos);
      var pimg = document.createElement('img');
      pimg.src = pd.image;
      pimg.alt = '';
      pimg.style.display = 'block';
      if (pd.imageWidth) {
        div.style.width = pd.imageWidth +
          (pd.imageUnit === 'px' ? 'px' : '%');
        pimg.style.width = '100%';
      }
      div.appendChild(pimg);
    }
    else {
      div.className = 'wom-placed' + (boxed ? '' : ' wom-placed-halo') + state;
      div.style.left = (ipos[0] * 100) + '%';
      div.style.top = (ipos[1] * 100) + '%';
      div.style.transform = labelTransform(lshape && lshape.labelPos);
      div.innerHTML = item.text || '';
    }
    if (answering) {
      // Double-click (or double-tap) removes a placed label in either mode.
      div.addEventListener('dblclick', function (e) {
        e.preventDefault();
        e.stopPropagation();
        self.placements[ti] = self.placements[ti].filter(function (it) {
          return it !== item;
        });
        self.refresh();
        self.triggerXAPI('interacted');
      });
      if (self.mode === 'drag') {
        div.addEventListener('pointerdown', function (e) {
          self.startDrag(e, { id: item.id, text: item.text,
            placed: true, item: item, el: div });
        });
      }
      else {
        div.classList.add('wom-placed-input');
        div.addEventListener('click', function () {
          if (item.obj >= 0) { self.openInput(item.obj); }
        });
      }
    }
    self.labelLayer.appendChild(div);
  };

  // Draw the connecting lines from each tray label to its marker (connect mode).
  WriteOnMap.prototype.updateConnections = function () {
    var self = this;
    if (self.mode !== 'connect' || !self.connectLayer || !self.root) { return; }
    self.connectLayer.innerHTML = '';
    if (self.current < 0) { return; }
    var rr = self.root.getBoundingClientRect();
    if (!rr.width || !rr.height) { return; }
    self.connectLayer.setAttribute('width', rr.width);
    self.connectLayer.setAttribute('height', rr.height);
    self.connectLayer.setAttribute('viewBox', '0 0 ' + rr.width + ' ' + rr.height);
    self.placements[self.current].forEach(function (item) {
      var labelEl = self.trayLabelEls[item.id];
      var markerEl = self.markerEls[item.id];
      if (!labelEl || !markerEl) { return; }
      var l = labelEl.getBoundingClientRect();
      var m = markerEl.getBoundingClientRect();
      var lx = l.left + l.width / 2 - rr.left;
      var ly = l.top + l.height / 2 - rr.top;
      var mx = m.left + m.width / 2 - rr.left;
      var my = m.top + m.height / 2 - rr.top;
      // Stop the line at the marker's edge so it doesn't cross the marker.
      var dx = mx - lx, dy = my - ly, len = Math.sqrt(dx * dx + dy * dy);
      var mr = (m.width || 12) / 2;
      if (len > mr) { mx -= dx / len * mr; my -= dy / len * mr; }
      var color = '#218de4';
      if (self.taskChecked(self.current)) {
        color = self.isItemCorrect(self.current, item) ? '#218de4' : '#ff3838';
      }
      self.connectLayer.appendChild(svgEl('line', {
        x1: lx, y1: ly, x2: mx, y2: my,
        stroke: color, 'stroke-width': 3, 'class': 'wom-connect-line'
      }));
    });
  };

  WriteOnMap.prototype.refresh = function () {
    var self = this;
    if (!self.svg) { return; }
    self.closeInput();
    self.svg.innerHTML = '';
    if (self.labelLayer) { self.labelLayer.innerHTML = ''; }
    self.markerEls = {};

    var ti = self.current;
    var task = self.tasks[ti];

    // Which tasks to render on the map: after checking, "combined" shows every
    // task's answers together; otherwise just the current task.
    // Per-task checking is always shown one task at a time — checking or
    // viewing one task must never render another task on the shared map.
    var combined = !self.perTask() && self.anyChecked() &&
      self.params.behaviour.resultsDisplay === 'combined';
    var showTasks;
    if (combined) {
      // Include a task only if it's been checked; also include the current
      // task while answering (so its instruction/answering UI shows). Never
      // reveal an unchecked task's answers or solution.
      showTasks = [];
      self.tasks.forEach(function (t, i) {
        if (self.taskChecked(i) || i === ti) {
          showTasks.push(i);
        }
      });
    }
    else {
      showTasks = ti >= 0 ? [ti] : [];
    }

    showTasks.forEach(function (si) {
      var st = self.tasks[si];
      // Solution is revealed only for a task that has actually been checked;
      // an unchecked (e.g. current) task always stays in answering view.
      var showSol = self.solutionsShown && self.taskChecked(si);
      // Input mode (answering only): a transparent hit layer captures clicks
      // anywhere; findDropTarget maps them to the nearest zone.
      if (!combined && self.mode === 'input' && !self.taskChecked(si)) {
        self.svg.appendChild(svgEl('rect', {
          x: 0, y: 0, width: VB, height: Math.round(VB * self.aspect),
          fill: 'transparent', 'class': 'wom-hit'
        }));
      }
      st.shapes.forEach(function (shape) {
        if (showSol) {
          self.drawShape(shape, 'wom-solution');
        }
        else if (self.taskChecked(si) || self.zonesVisible(si)) {
          self.drawShape(shape, 'wom-zone');
        }
      });
      if (!showSol) {
        self.placements[si].forEach(function (item) {
          self.addPlaced(si, item);
        });
      }
      else {
        st.shapes.forEach(function (shape) {
          if (!answerable(shape)) { return; }
          var c = markerPos(shape, self.aspect);
          var div = document.createElement('div');
          div.style.left = (c[0] * 100) + '%';
          div.style.top = (c[1] * 100) + '%';
          div.style.transform = labelTransform(shape.labelPos);
          if (shape.useImage && shape.imgSrc) {
            var sib = self.params.behaviour.labelStyle !== 'halo';
            div.className = 'wom-placed wom-placed-solution wom-placed-img' +
              (sib ? ' wom-img-box' : ' wom-img-halo');
            var simg = document.createElement('img');
            simg.src = shape.imgSrc;
            simg.alt = '';
            simg.style.display = 'block';
            if (shape.imageWidth) {
              div.style.width = shape.imageWidth +
                (shape.imageUnit === 'px' ? 'px' : '%');
              simg.style.width = '100%';
            }
            div.appendChild(simg);
          }
          else {
            var sboxed = self.params.behaviour.labelStyle !== 'halo';
            div.className = 'wom-placed wom-placed-solution' +
              (sboxed ? '' : ' wom-placed-halo');
            div.innerHTML = shape.name;
          }
          self.labelLayer.appendChild(div);
        });
      }
    });

    var playing = !self.taskChecked(self.current);
    if (playing && ti >= 0) {
      self.renderInstruction(self.promptText, task);
    }
    else {
      self.promptText.innerHTML = '';
    }

    self.renderTray();
    self.renderChips();

    var curChecked = self.taskChecked(self.current);
    self.checkBtn.style.display =
      (!curChecked && self.canCheckNow() &&
       (self.perTask() || !self.solutionsShown)) ? '' : 'none';
    self.solutionBtn.style.display =
      ((self.perTask() ? self.taskChecked(self.current) : self.anyChecked()) &&
       !self.solutionsShown &&
       self.params.behaviour.enableSolutionsButton) ? '' : 'none';
    self.viewAnswerBtn.style.display = (self.solutionsShown && (self.perTask() ? self.taskChecked(self.current) : true)) ? '' : 'none';
    // "Retry" and the score line appear only once every task is checked.
    self.retryBtn.style.display =
      (self.allChecked() && self.params.behaviour.enableRetry) ? '' : 'none';
    self.endActionsEl.style.display =
      ((self.perTask() ? self.taskChecked(self.current) : self.anyChecked()) ||
       self.solutionsShown) ? '' : 'none';
    self.resultEl.style.display = self.allChecked() ? '' : 'none';

    // Map interactivity: input mode needs clicks on zones; drag mode handles
    // its own pointer events on chips. Lock once results are shown.
    if (self.svg) {
      var locked = self.taskChecked(self.current);
      self.svg.style.pointerEvents =
        (self.mode === 'input' && !locked) ? 'auto' : 'none';
      self.svg.style.cursor =
        (self.mode === 'input' && !locked) ? 'pointer' : 'default';
    }

    self.typesetMath();
    self.trigger('resize');

    // After layout: size percent images and (connect) draw the link lines.
    var afterLayout = function () {
      self.applyImageSizes();
      if (self.mode === 'connect') { self.updateConnections(); }
      // Images may have grown after layout — let H5P resize the frame so their
      // bottom edge isn't clipped.
      self.trigger('resize');
    };
    if (window.requestAnimationFrame) {
      window.requestAnimationFrame(afterLayout);
    }
    else {
      window.setTimeout(afterLayout, 0);
    }
  };

  WriteOnMap.prototype.typesetMath = function () {
    var self = this;
    var root = self.root || self.mapWrap;
    if (!root) { return; }
    var data = {
      '$target': (window.H5P && H5P.jQuery) ? H5P.jQuery(root) : null,
      library: 'H5P.WriteOnMap', key: 'newDom'
    };
    try {
      if (typeof self.trigger === 'function') {
        self.trigger('domChanged', data, { bubbles: true, external: true });
      }
    } catch (e) { /* ignore */ }
    try {
      if (window.H5P && H5P.externalDispatcher) {
        H5P.externalDispatcher.trigger('domChanged', data);
      }
    } catch (e) { /* ignore */ }
    try {
      if (window.MathJax) {
        if (typeof window.MathJax.typesetPromise === 'function') {
          window.MathJax.typesetPromise([root]);
        }
        else if (window.MathJax.Hub && window.MathJax.Hub.Queue) {
          window.MathJax.Hub.Queue(['Typeset', window.MathJax.Hub, root]);
        }
      }
    } catch (e) { /* ignore */ }
  };

  // ------------------------------------------------------------------- chips

  WriteOnMap.prototype.renderChips = function () {
    var self = this;
    self.tabsEl.innerHTML = '';
    var results = self.anyChecked() ? self.objectResults() : null;

    self.tasks.forEach(function (task, ti) {
      var chip = document.createElement('button');
      chip.type = 'button';
      var cls = 'wom-chip';
      var sep = self.params.behaviour.resultsDisplay === 'separate';
      var answering = !self.taskChecked(self.current);
      if (ti === self.current && (sep || answering || self.perTask())) {
        cls += ' wom-chip-active';
      }
      chip.className = cls;

      var num = document.createElement('span');
      num.className = 'wom-chip-num';
      num.textContent = ti + 1;
      chip.appendChild(num);

      if (self.taskChecked(ti) && results) {
        var objs = results[ti];
        var correct = objs.filter(function (o) { return o.correct; }).length;
        var wrong = objs.filter(function (o) {
          return o.inMax && !o.correct;
        }).length;
        var counts = document.createElement('span');
        counts.className = 'wom-chip-counts';
        var ok = document.createElement('span');
        ok.className = 'wom-chip-ok';
        ok.textContent = '\u2713 ' + correct;
        var no = document.createElement('span');
        no.className = 'wom-chip-no';
        no.textContent = '\u2717 ' + wrong;
        counts.appendChild(ok);
        counts.appendChild(no);
        chip.appendChild(counts);
      }
      else {
        var homeCount = task.shapes.filter(function (s) {
          return s.name && !s.noName;
        }).length;
        var placedCount = self.placements[ti].length;
        var prog = document.createElement('span');
        prog.className = 'wom-chip-prog';
        prog.textContent = placedCount + ' | ' + homeCount;
        chip.appendChild(prog);
      }

      var free = self.params.behaviour.navigation !== 'fixed';
      // After checking or showing the solution, tasks stay navigable only in
      // "separate" results mode (so each task's result/solution can be viewed).
      chip.disabled = self.perTask()
        ? !free
        : (answering ? !free : !sep);
      chip.addEventListener('click', function () {
        if (chip.disabled) { return; }
        self.current = ti;
        // Moving to a not-yet-checked task leaves the solution view.
        if (self.perTask() && !self.taskChecked(ti)) {
          self.solutionsShown = false;
        }
        self.refresh();
      });
      self.tabsEl.appendChild(chip);
    });
  };

  // ------------------------------------------------------------------ scoring

  // Is a single placed item correct for its object?
  WriteOnMap.prototype.isItemCorrect = function (ti, item) {
    var self = this;
    var shapes = self.tasks[ti].shapes;
    if (item.obj >= 0) {
      var shape = shapes[item.obj];
      if (!shape || !shape.name || shape.noName) { return false; }
      if (self.mode === 'input') {
        return normText(item.text) === normText(shape.name);
      }
      // drag / connect: correct if the label's home is this object, OR if this
      // object shares the same name as the label's home (two same-named zones,
      // e.g. two "Malaysia" parts).
      if (item.id === 'o' + item.obj) { return true; }
      if (item.id && item.id.charAt(0) === 'o') {
        var home = shapes[parseInt(item.id.slice(1), 10)];
        if (home && home.name &&
            normText(home.name) === normText(shape.name)) {
          return true;
        }
      }
      return false;
    }
    // Free placement: correct if the label sits inside any object whose name
    // matches the label's home name (covers same-named objects too).
    if (item.id && item.id.charAt(0) === 'o') {
      var oi = parseInt(item.id.slice(1), 10);
      var homeName = shapes[oi] ? normText(shapes[oi].name) : '';
      var tol = self.params.behaviour.tolerance / 100;
      for (var k = 0; k < shapes.length; k++) {
        if (homeName && normText(shapes[k].name) === homeName &&
            hitShape(shapes[k], item.pos, self.aspect, tol)) {
          return true;
        }
      }
    }
    return false;
  };

  WriteOnMap.prototype.objectResults = function () {
    var self = this;
    return self.tasks.map(function (task, ti) {
      var out = [];
      task.shapes.forEach(function (shape, i) {
        if (!answerable(shape)) { return; }
        var correct;
        if (self.zonesVisible(ti)) {
          var item = self.itemForObj(ti, i);
          correct = !!(item && self.isItemCorrect(ti, item));
        }
        else {
          correct = self.placements[ti].some(function (it) {
            return it.id === 'o' + i && self.isItemCorrect(ti, it);
          });
        }
        out.push({ correct: correct, inMax: true });
      });
      return out;
    });
  };

  WriteOnMap.prototype.correctObjects = function () {
    var n = 0;
    this.objectResults().forEach(function (objs) {
      objs.forEach(function (o) { if (o.correct) { n++; } });
    });
    return n;
  };

  WriteOnMap.prototype.maxObjects = function () {
    var n = 0;
    this.objectResults().forEach(function (objs) {
      objs.forEach(function (o) { if (o.inMax) { n++; } });
    });
    return Math.max(1, n);
  };

  WriteOnMap.prototype.check = function (silent) {
    var self = this;
    self.closeInput();
    self.solutionsShown = false;
    if (self.perTask()) {
      if (self.current >= 0) { self.checkedTasks[self.current] = true; }
    }
    else {
      self.checkedTasks = self.tasks.map(function () { return true; });
    }
    // Score line + xAPI only once every task has been checked.
    if (self.allChecked()) {
      var score = self.correctObjects();
      var max = self.maxObjects();
      self.resultEl.textContent = (self.params.l10n.result ||
        'You got @score of @total points.')
        .replace('@score', score).replace('@total', max);
      if (!silent) {
        self.triggerXAPIScored(score, max, 'answered', true, score >= max);
      }
    }
    else {
      self.resultEl.textContent = '';
    }
    self.refresh();
  };

  // -------------------------------------------------- question type contract

  WriteOnMap.prototype.getAnswerGiven = function () {
    return this.anyChecked() || this.placements.some(function (pl) {
      return pl.length > 0;
    });
  };

  WriteOnMap.prototype.getScore = function () { return this.correctObjects(); };
  WriteOnMap.prototype.getMaxScore = function () { return this.maxObjects(); };

  WriteOnMap.prototype.showSolutions = function () {
    var self = this;
    if (!self.anyChecked()) { self.check(true); }
    self.solutionsShown = true;
    self.refresh();
  };

  WriteOnMap.prototype.resetTask = function () {
    var self = this;
    self.initState();
    self.resultEl.textContent = '';
    if (self.svg) { self.refresh(); }
  };

  // ------------------------------------------- tulemused Moodle'ile (xAPI)

  /**
   * Iga ülesande punktid { raw, max } — sama arvestus mis koondskooril — ja
   * objektide kaupa tulemus items: [{ label, correct, inMax }].
   */
  WriteOnMap.prototype.getTaskScores = function () {
    var self = this;
    return self.objectResults().map(function (objs, ti) {
      var labels = [];
      self.tasks[ti].shapes.forEach(function (shape, i) {
        if (answerable(shape)) {
          labels.push(stripTags(shape.name).replace(/\s+/g, ' ').trim() || ('#' + (i + 1)));
        }
      });
      var raw = 0;
      var max = 0;
      var items = objs.map(function (o, k) {
        if (o.correct) { raw++; }
        if (o.inMax) { max++; }
        return { label: labels[k] || ('#' + (k + 1)), correct: o.correct, inMax: o.inMax };
      });
      return { raw: raw, max: max, items: items };
    });
  };

  /**
   * Ülesannete kaupa xAPI-laused (getXAPIData lapsed). Objekti ID saab lõppu
   * "?subContentId=task-N": Moodle (mod_h5pactivity) seob sellised laused
   * sama katse alla. Tüüp 'choice': Moodle'i aruandes on iga objekt rida
   * (õige vastus / õpilase vastus) ja all ülesande skoor. firstNum on
   * esimese ülesande number (vaikimisi 1); OnMap annab siia oma sakinumbri.
   */
  WriteOnMap.prototype.getXAPITaskStatements = function (firstNum) {
    var self = this;
    var n0 = firstNum || 1;
    return self.getTaskScores().map(function (sc, ti) {
      var num = n0 + ti;
      var event = self.createXAPIEventTemplate('answered');
      var st = event.data.statement;
      var parentId = st.object.id || '';
      st.object.id = parentId +
        (parentId.indexOf('?subContentId=') >= 0 ? '-' : '?subContentId=') +
        'task-' + num;
      var def = event.getVerifiedStatementValue(['object', 'definition']);
      var label = String(self.params.l10n.taskLabel || '@num').replace('@num', num);
      var text = stripTags(self.tasks[ti].instruction).replace(/\s+/g, ' ').trim();
      def.description = { 'en-US': text ? label + ': ' + text : label };
      def.type = 'http://adlnet.gov/expapi/activities/cmi.interaction';
      def.interactionType = 'choice';
      def.choices = sc.items.map(function (it, k) {
        return { id: String(k), description: { 'en-US': it.label } };
      });
      def.correctResponsesPattern = [sc.items.map(function (it, k) {
        return it.inMax ? String(k) : null;
      }).filter(function (x) { return x !== null; }).join('[,]')];
      event.setScoredResult(sc.raw, sc.max, self, true, sc.raw >= sc.max);
      st.result.response = sc.items.map(function (it, k) {
        return it.correct ? String(k) : null;
      }).filter(function (x) { return x !== null; }).join('[,]');
      st.context = st.context || {};
      st.context.contextActivities = st.context.contextActivities || {};
      st.context.contextActivities.parent = [{ id: parentId, objectType: 'Activity' }];
      return { statement: st };
    });
  };

  WriteOnMap.prototype.getXAPIData = function () {
    var self = this;
    var event = self.createXAPIEventTemplate('answered');
    var def = event.getVerifiedStatementValue(['object', 'definition']);
    def.description = { 'en-US': self.params.taskDescription || 'Place on Map' };
    def.type = 'http://adlnet.gov/expapi/activities/cmi.interaction';
    // 'compound': koondlause, mille üksikasjad on lastes (ülesannete kaupa).
    def.interactionType = 'compound';
    event.setScoredResult(self.getScore(), self.getMaxScore(), self, true,
      self.getScore() >= self.getMaxScore());
    return {
      statement: event.data.statement,
      children: self.getXAPITaskStatements(1)
    };
  };

  WriteOnMap.prototype.getTitle = function () {
    return (this.extras && this.extras.metadata && this.extras.metadata.title) ||
      'Place on Map';
  };

  WriteOnMap.prototype.getCurrentState = function () {
    var self = this;
    if (!self.getAnswerGiven()) { return; }
    return {
      placements: self.placements,
      current: self.current,
      checkedTasks: self.checkedTasks
    };
  };

  return WriteOnMap;
})(H5P.jQuery, H5P.EventDispatcher);
