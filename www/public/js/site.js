var lazyLoadInstance;
$(document).ready(function() { 
    lazyLoadInstance = new LazyLoad({elements_selector: ".lazy"}).update();

    setInterval(setTopBannerHeight, 10000); 

    $('#autocomplete').on('paste', function(event) {
      const clipboardData = event.originalEvent.clipboardData || window.clipboardData;
      if (!clipboardData) return;

      event.preventDefault();

      const input = this;
      const pastedText = clipboardData.getData('text').trim();
      const start = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
      const end = typeof input.selectionEnd === 'number' ? input.selectionEnd : input.value.length;

      input.value = input.value.slice(0, start) + pastedText + input.value.slice(end);

      const cursorPosition = start + pastedText.length;
      input.setSelectionRange(cursorPosition, cursorPosition);
      $(input).trigger('input').trigger('keyup');
    });

    $('#autocomplete').autocomplete({
      autoSelectFirst: true,
      serviceUrl: function(query) {
        return '/autocomplete/' + encodeURIComponent(query.trimStart().toLowerCase());
      },
      ajaxSettings: {
        type: 'GET',
        dataType: 'json',
        data: {} // Override to send no data/parameters
      },
      params: {}, // No additional parameters
      paramName: '', // Empty param name
      dataType: 'json',
      groupBy: 'groupBy',
      minChars: 2, // Require at least 2 characters to reduce server load
      deferRequestBy: 300, // Wait 300ms after user stops typing before making request
      noCache: false, // Enable caching for better performance
      maxHeight: 400, // Increase max height for more suggestions
      showNoSuggestionNotice: true, // Show "no results" message
      noSuggestionNotice: 'No characters, corporations, or alliances found', // Custom message
      onSelect: function (suggestion) {
          window.location = '/' + suggestion.data.type + '/' + suggestion.data.id;
      },
      onSearchStart: function(params) {
        // Optional: Add loading indicator
        $('#autocomplete').addClass('loading');
      },
      onSearchComplete: function(query, suggestions) {
        // Remove loading indicator
        $('#autocomplete').removeClass('loading');
      },
      onSearchError: function(query, jqXHR, textStatus, errorThrown) {
        console.error('Autocomplete search failed:', {
          query: query,
          status: jqXHR.status,
          statusText: textStatus,
          error: errorThrown
        });
        
        // Remove loading indicator
        $('#autocomplete').removeClass('loading');
        
        // Show user-friendly error (optional)
        if (jqXHR.status === 500) {
          console.warn('Search temporarily unavailable');
        } else if (jqXHR.status === 0) {
          console.warn('Network connection issue');
        }
      },
      transformResult: function(response, originalQuery) {
        // Handle potential response parsing issues
        try {
          if (typeof response === 'string') {
            response = JSON.parse(response);
          }
          return response;
        } catch (e) {
          console.error('Failed to parse autocomplete response:', e);
          return { suggestions: [] };
        }
      }
    });

    $('[data-toggle="tooltip"]').tooltip({trigger: 'click', title: 'data', placement: 'top'});

    $('#char-tbody').tooltip({selector: '.duration button', trigger: 'hover focus'})
        .on('click', '.duration button', function() { this.focus(); });

    if ($('#char-tbody[list_id]').length) {
        rosterTab = $("#charsbar .active");
        $("#loadMore").on('click', loadNextPage);
        $("#charsbar a").on('click', changeWhich);
        loadNextPage();
    }

    // Listen for / key, if pressed, put focus on search box (#autocomplete)
    $(document).keyup(function(e) {
        if ($("input:focus, textarea:focus").length === 0 && e.key === '/' && e.ctrlKey !== true && e.shiftKey !== true) {
            $("#autocomplete").focus();
        }
    });
});

function changeWhich(event) {
    event.stopPropagation();
    rosterTab = $(event.currentTarget).parent();
    page = 1;

    loadNextPage();
    return false;
}

var page = 1;
var rosterTab;
var rosterRequest;
function loadNextPage() {
    $("#loadMore").text('Loading…').prop('disabled', true);
    const which = rosterTab.attr('which');
    const tbody = $('#char-tbody');
    const path = tbody.attr('list_scope') === 'alliance' ? 'alli/corp' : 'corp/char';
    const url = '/list/' + path + '/' + which + '/' + tbody.attr('list_id') + '/' + page;
    if (rosterRequest) rosterRequest.abort();
    const started = tbody.attr('data-started');
    rosterRequest = $.get(url, started ? {v: started} : {}, function(data) {
        if (page === 1) {
            $("#charsbar .active").removeClass('active');
            rosterTab.addClass('active');
            $('#date-title').text(which === 'current' ? 'Joined' : 'Departed / Joined');
            tbody.empty();
        }
        addHistoryData(tbody, data);
    })
        .fail(function(_, status) {
            if (status !== 'abort') $('#loadMore').text('Retry').prop('disabled', false).show();
        });
}

function addHistoryData(tbody, data) {
    const before = tbody.children().length;
    if (typeof data === 'string') tbody.append(data);
    const added = tbody.children().length - before;
    if (!added && !before) tbody.html('<tr><td colspan="3">No records found.</td></tr>');
    new LazyLoad({elements_selector: ".lazy"}).update();
    if (added === 250 && page < 41) {
        page++;
        $("#loadMore").text('Load more').prop('disabled', false).show().blur();
    } else {
        $("#loadMore").hide();
    }
}

var lastHeight = 0;
function setTopBannerHeight() {
    let height = document.getElementById('topbanner').clientHeight;
    if (height > lastHeight) {
        $("#topbanner").css('height', height).css('min-height', height);
        lastHeight = height;
    }
}
